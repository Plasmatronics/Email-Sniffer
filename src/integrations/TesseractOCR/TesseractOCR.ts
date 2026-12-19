import { mkdir } from "node:fs/promises";
import Tesseract from "tesseract.js";
import { logger } from "../../infrastructure";

const WORKER_CAP_MAX = 10;

export interface OCRResult {
	text: string;
	confidence: number;
}

export interface OCRClientConfig {
	workerCap: number;
	cachePath: string;
}

export interface OCRClient {
	recognize(pngBuffer: Buffer<ArrayBuffer>): Promise<OCRResult>;
}

export class TesseractOCRClient implements OCRClient {
	private readonly serviceName = "TesseractOCRClient";
	private scheduler: Tesseract.Scheduler | null = null;
	private initSchedulerPromise: Promise<Tesseract.Scheduler> | null = null;
	private closeSchedulerPromise: Promise<void> | null = null;
	private activeRecognitions = new Set<Promise<OCRResult>>();
	private readonly childLogger = logger.child({
		serviceName: this.serviceName,
	});

	private constructor(private readonly config: OCRClientConfig) {}

	static async create(config: OCRClientConfig): Promise<TesseractOCRClient> {
		const client = new TesseractOCRClient(config);
		await client.initializeOCRScheduler();
		return client;
	}

	async initializeOCRScheduler(): Promise<Tesseract.Scheduler> {
		try {
			if (this.closeSchedulerPromise) await this.closeSchedulerPromise;
			if (this.initSchedulerPromise) return await this.initSchedulerPromise;
			if (this.scheduler) return this.scheduler;

			this.childLogger.debug("Initializing scheduler");
			this.initSchedulerPromise = this.createScheduler();
			this.scheduler = await this.initSchedulerPromise;
			this.childLogger.debug("Successfully initialized scheduler");
			return this.scheduler;
		} catch (err: unknown) {
			throw new Error(
				`Error during scheduler initialization: ${err instanceof Error ? err.message : "An unknown error occurred."}`,
				{ cause: err },
			);
		} finally {
			this.initSchedulerPromise = null;
		}
	}

	private async createScheduler(): Promise<Tesseract.Scheduler> {
		let scheduler: Tesseract.Scheduler | null = null;

		try {
			const { workerCap, cachePath } = this.config;
			this.validateWorkerCap(workerCap);

			this.childLogger.debug({ cachePath }, "Initializing OCR cache");
			await mkdir(cachePath, { recursive: true });
			scheduler = Tesseract.createScheduler();
			this.childLogger.debug("Successfully initialized OCR cache");

			this.childLogger.debug({ workerCap }, "Creating OCR workers");
			for (let i = 0; i < workerCap; i++) {
				const worker = await Tesseract.createWorker("eng", undefined, {
					cachePath,
				});
				scheduler.addWorker(worker);
			}
			this.childLogger.debug({ workerCount: workerCap }, "Created OCR workers");

			return scheduler;
		} catch (err: unknown) {
			const errors: Error[] = [
				new Error(
					`Error during worker creation: ${err instanceof Error ? err.message : "An unknown error occurred."}`,
					{ cause: err },
				),
			];

			if (scheduler) {
				try {
					await scheduler.terminate();
				} catch (terminateErr: unknown) {
					if (terminateErr instanceof Error) errors.push(terminateErr);
					else {
						errors.push(
							new Error(`An unknown error occurred during scheduler closure`, {
								cause: terminateErr,
							}),
						);
					}
				}
			}

			if (errors.length > 1)
				throw new AggregateError(
					errors,
					"An error occurred during scheduler creation and subsequent shutdown",
					{ cause: err },
				);
			else throw errors[0];
		}
	}

	async recognize(pngBuffer: Buffer<ArrayBuffer>): Promise<OCRResult> {
		this.childLogger.debug("Initializing recognize operation");
		const recognizePromise = this.recognizeInternal(pngBuffer);
		this.activeRecognitions.add(recognizePromise);

		try {
			const res = await recognizePromise;
			this.childLogger.debug("Successfully completed recognize operation");
			return res;
		} finally {
			this.activeRecognitions.delete(recognizePromise);
		}
	}

	private async recognizeInternal(
		pngBuffer: Buffer<ArrayBuffer>,
	): Promise<OCRResult> {
		try {
			if (this.closeSchedulerPromise)
				throw new Error("Cannot recognize while OCR scheduler is closing");

			const scheduler = this.scheduler;
			if (!scheduler)
				throw new Error(
					"Attempting to recognize on an uninitialized OCRClient. Please initiailize first.",
				);

			const ocrRes = await scheduler.addJob("recognize", pngBuffer);
			return { text: ocrRes.data.text, confidence: ocrRes.data.confidence };
		} catch (err: unknown) {
			throw new Error(
				`Error during recognition in OCRClient: ${err instanceof Error ? err.message : "An unknown error has occurred"}`,
				{ cause: err },
			);
		}
	}

	async shutdownScheduler(): Promise<void> {
		if (this.closeSchedulerPromise) return this.closeSchedulerPromise;
		this.childLogger.debug("Initializing scheduler shutdown");

		const closePromise = this.drainAndClose();
		this.closeSchedulerPromise = closePromise;
		try {
			await closePromise;
			this.childLogger.debug("Successfully completed scheduler shutdown");
		} finally {
			this.closeSchedulerPromise = null;
		}
	}

	private async drainAndClose(): Promise<void> {
		await Promise.allSettled(this.activeRecognitions);
		await this.closeScheduler();
	}

	private async closeScheduler(): Promise<void> {
		try {
			if (this.initSchedulerPromise) await this.initSchedulerPromise;
			if (!this.scheduler) return;

			await this.scheduler.terminate();

			this.scheduler = null;
		} catch (err: unknown) {
			throw new Error(
				`Error during scheduler closure: ${err instanceof Error ? err.message : "An unknown error occurred."}`,
				{ cause: err },
			);
		}
	}

	private validateWorkerCap(workerCap: number): void {
		if (
			Number.isNaN(workerCap) ||
			workerCap <= 0 ||
			!Number.isInteger(workerCap) ||
			workerCap > WORKER_CAP_MAX
		)
			throw new Error("Invalid configurable worker cap");
	}
}
