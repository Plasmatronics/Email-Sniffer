import { beforeEach, describe, expect, test, vi } from "vitest";
import { TesseractOCRClient } from "./TesseractOCR";

const { createScheduler, createWorker } = vi.hoisted(() => ({
	createScheduler: vi.fn(),
	createWorker: vi.fn(),
}));

vi.mock("tesseract.js", () => ({
	default: {
		createScheduler,
		createWorker,
	},
}));

const createSchedulerMock = () => ({
	addJob: vi.fn(),
	addWorker: vi.fn(),
	terminate: vi.fn().mockResolvedValue(undefined),
});

const createWorkerMock = (id: string) => ({
	id,
	terminate: vi.fn().mockResolvedValue(undefined),
});

const imageBuffer = Buffer.from("png data") as Buffer<ArrayBuffer>;
const cachePath = ".cache/tesseract";

describe("TesseractOCRClient", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		createWorker.mockResolvedValue(createWorkerMock("worker-1"));
	});

	test("creates the configured number of workers", async () => {
		const scheduler = createSchedulerMock();
		createScheduler.mockReturnValue(scheduler);

		await TesseractOCRClient.create({ workerCap: 3, cachePath });

		expect(createScheduler).toHaveBeenCalledOnce();
		expect(createWorker).toHaveBeenCalledTimes(3);
		expect(createWorker).toHaveBeenNthCalledWith(
			1,
			"eng",
			undefined,
			expect.objectContaining({
				cachePath: expect.stringContaining(".cache"),
			}),
		);
		expect(createWorker).toHaveBeenNthCalledWith(
			2,
			"eng",
			undefined,
			expect.any(Object),
		);
		expect(createWorker).toHaveBeenNthCalledWith(
			3,
			"eng",
			undefined,
			expect.any(Object),
		);
		expect(scheduler.addWorker).toHaveBeenCalledTimes(3);
	});

	test.each([NaN, 0, -1, 1.5, 11])(
		"rejects an invalid worker cap: %s",
		async (workerCap) => {
			await expect(
				TesseractOCRClient.create({ workerCap, cachePath }),
			).rejects.toThrow("Invalid configurable worker cap");
			expect(createScheduler).not.toHaveBeenCalled();
			expect(createWorker).not.toHaveBeenCalled();
		},
	);

	test("returns recognized text and confidence", async () => {
		const scheduler = createSchedulerMock();
		createScheduler.mockReturnValue(scheduler);
		scheduler.addJob.mockResolvedValue({
			data: { text: "Jane Doe", confidence: 94.5 },
		});
		const client = await TesseractOCRClient.create({ workerCap: 1, cachePath });

		await expect(client.recognize(imageBuffer)).resolves.toEqual({
			text: "Jane Doe",
			confidence: 94.5,
		});
		expect(scheduler.addJob).toHaveBeenCalledOnce();
		expect(scheduler.addJob).toHaveBeenCalledWith("recognize", imageBuffer);
	});

	test("wraps recognition failures with client context", async () => {
		const scheduler = createSchedulerMock();
		createScheduler.mockReturnValue(scheduler);
		scheduler.addJob.mockRejectedValue(new Error("recognition failed"));
		const client = await TesseractOCRClient.create({ workerCap: 1, cachePath });

		await expect(client.recognize(imageBuffer)).rejects.toMatchObject({
			message: "Error during recognition in OCRClient: recognition failed",
			cause: expect.objectContaining({ message: "recognition failed" }),
		});
	});

	test("cleans up the scheduler when worker creation fails", async () => {
		const scheduler = createSchedulerMock();
		createScheduler.mockReturnValue(scheduler);
		createWorker
			.mockResolvedValueOnce(createWorkerMock("worker-1"))
			.mockRejectedValueOnce(new Error("worker failed"));

		await expect(
			TesseractOCRClient.create({ workerCap: 2, cachePath }),
		).rejects.toThrow("Error during worker creation: worker failed");
		expect(scheduler.terminate).toHaveBeenCalledOnce();
	});

	test("reports scheduler cleanup failures during worker creation", async () => {
		const scheduler = createSchedulerMock();
		createScheduler.mockReturnValue(scheduler);
		scheduler.terminate.mockRejectedValue(new Error("cleanup failed"));
		createWorker.mockRejectedValue(new Error("worker failed"));

		await expect(
			TesseractOCRClient.create({ workerCap: 1, cachePath }),
		).rejects.toMatchObject({
			message:
				"Error during scheduler initialization: An error occurred during scheduler creation and subsequent shutdown",
			cause: expect.any(AggregateError),
		});
	});

	test("waits for active recognition before terminating the scheduler", async () => {
		const scheduler = createSchedulerMock();
		createScheduler.mockReturnValue(scheduler);
		let resolveRecognition: (value: unknown) => void;
		scheduler.addJob.mockReturnValue(
			new Promise((resolve) => {
				resolveRecognition = resolve;
			}),
		);
		const client = await TesseractOCRClient.create({ workerCap: 1, cachePath });

		const recognition = client.recognize(imageBuffer);
		await Promise.resolve();
		const close = client.shutdownScheduler();

		expect(scheduler.terminate).not.toHaveBeenCalled();

		resolveRecognition!({ data: { text: "done", confidence: 88 } });
		await recognition;
		await close;

		expect(scheduler.terminate).toHaveBeenCalledOnce();
	});

	test("rejects recognition started after shutdown begins", async () => {
		const scheduler = createSchedulerMock();
		createScheduler.mockReturnValue(scheduler);
		const client = await TesseractOCRClient.create({ workerCap: 1, cachePath });

		const close = client.shutdownScheduler();

		await expect(client.recognize(imageBuffer)).rejects.toThrow(
			"Cannot recognize while OCR scheduler is closing",
		);
		await close;
	});

	test("shares one shutdown operation across concurrent close calls", async () => {
		const scheduler = createSchedulerMock();
		createScheduler.mockReturnValue(scheduler);
		const client = await TesseractOCRClient.create({ workerCap: 1, cachePath });

		const firstClose = client.shutdownScheduler();
		const secondClose = client.shutdownScheduler();

		await Promise.all([firstClose, secondClose]);

		expect(scheduler.terminate).toHaveBeenCalledOnce();
	});

	test("can initialize a new scheduler after closing", async () => {
		const firstScheduler = createSchedulerMock();
		const secondScheduler = createSchedulerMock();
		createScheduler
			.mockReturnValueOnce(firstScheduler)
			.mockReturnValueOnce(secondScheduler);
		const client = await TesseractOCRClient.create({ workerCap: 1, cachePath });

		await client.shutdownScheduler();
		await expect(client.initializeOCRScheduler()).resolves.toBe(
			secondScheduler,
		);

		expect(createScheduler).toHaveBeenCalledTimes(2);
	});
});
