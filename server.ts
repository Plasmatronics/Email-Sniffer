import {
	companyWebsiteCollectionConfig,
	domainConfidenceScorerConfig,
	domainFinderConfig,
	inferredEmailConfidenceScorerConfig,
	loadEnv,
	ocrPdfExtractionStrategyConfig,
	patternFinderConfig,
	slidingWindowPatternInferenceStrategyConfig,
	webSearcherConfig,
	webSearcherQueryAddons,
} from "./src/config";
import express from "express";
import z from "zod";
import {
	DomainConfidenceScorer,
	DocumentClamper,
	EmailExtractor,
	EmailGenerator,
	HTMLParserStrategy,
	MXRecordRetriever,
	PDFParserStrategy,
	SMTPVerifier,
	TextChunker,
	WebsiteEmailCrawler,
	SerpClient,
	SnifferIntegration,
	EmailPatternInferrer,
	WebSearcher,
	WebSearchCollector,
	CompanyWebsiteCollector,
	DomainAndPatternAggregator,
	InferredEmailConfidenceScorer,
	PlaywrightWebsiteFetcher,
	DomainFinder,
	PatternFinder,
	SMTPPatternFinder,
	WebPatternFinder,
	LinkExtractor,
	OCRExtractionStrategy,
	TesseractOCRClient,
	TextExtractionStrategy,
	SlidingWindowPatternInferenceStrategy,
	DictionaryLookup,
	CompromisePeopleFinder,
} from "./src";

const {
	fromEmail,
	ehloHostName,
	serverPort: serverPortNumber,
	apiKey,
	tesseractCachePath,
} = loadEnv();

let websiteFetcher: PlaywrightWebsiteFetcher;
try {
	websiteFetcher = await PlaywrightWebsiteFetcher.createFetcher({});
} catch (error: unknown) {
	console.error("Failed to launch Playwright browser:", error);
	process.exit(1);
}

let ocrClient: TesseractOCRClient;
try {
	ocrClient = await TesseractOCRClient.create({
		workerCap: 2,
		cachePath: tesseractCachePath,
	});
} catch (error: unknown) {
	console.error("Failed to initialize Tesseract OCR:", error);

	try {
		await websiteFetcher.close();
	} catch (closeError: unknown) {
		console.error("Browser shutdown failed", closeError);
	}

	process.exit(1);
}

const linkExtractor = new LinkExtractor();
const ocrPdfExtractionStrategy = new OCRExtractionStrategy(
	ocrPdfExtractionStrategyConfig,
	ocrClient,
	linkExtractor,
);
const textPdfExtractionStrategy = new TextExtractionStrategy(linkExtractor);

const webSearcher = new WebSearcher(new SerpClient(apiKey), {
	queryAddons: webSearcherQueryAddons,
});
const websiteCrawler = new WebsiteEmailCrawler(
	[
		new HTMLParserStrategy(),
		new PDFParserStrategy(textPdfExtractionStrategy, ocrPdfExtractionStrategy),
	],
	new EmailExtractor(new TextChunker(), new DocumentClamper()),
	new EmailPatternInferrer(new TextChunker(), [
		new SlidingWindowPatternInferenceStrategy(
			slidingWindowPatternInferenceStrategyConfig,
			new DictionaryLookup(),
			new CompromisePeopleFinder(),
		),
	]),
	websiteFetcher,
);
const domainConfidenceScorer = new DomainConfidenceScorer(
	domainConfidenceScorerConfig,
);
const mxRecordRetriever = new MXRecordRetriever();

const companyWebsiteEmailEvidenceCollector = new CompanyWebsiteCollector(
	{ websiteCrawler },
	companyWebsiteCollectionConfig,
);
const webSearchEmailEvidenceCollector = new WebSearchCollector(
	{
		webSearcher,
		websiteCrawler,
	},
	webSearcherConfig,
);
const domainResultAndPatternAggregator = new DomainAndPatternAggregator();
const smtpVerifier = new SMTPVerifier(fromEmail, ehloHostName);
const inferredEmailConfidenceScorer = new InferredEmailConfidenceScorer(
	inferredEmailConfidenceScorerConfig,
);
const domainFinder = new DomainFinder(
	companyWebsiteEmailEvidenceCollector,
	domainResultAndPatternAggregator,
	webSearchEmailEvidenceCollector,
	mxRecordRetriever,
	domainConfidenceScorer,
	domainFinderConfig,
);
const patternFinder = new PatternFinder(
	new SMTPPatternFinder(
		smtpVerifier,
		inferredEmailConfidenceScorer,
		patternFinderConfig,
	),
	new WebPatternFinder(
		webSearchEmailEvidenceCollector,
		domainResultAndPatternAggregator,
		smtpVerifier,
		inferredEmailConfidenceScorer,
	),
);
const emailGenerator = new EmailGenerator(domainFinder, patternFinder);

const app = express();
app.use(express.json());

app.post("/email-inferences", async (req, res) => {
	try {
		const InferenceArgumentsSchema = z.object({
			firstName: z.string().min(2),
			lastName: z.string().min(2),
			companyUrl: z.string(),
		});

		const { firstName, lastName, companyUrl } = InferenceArgumentsSchema.parse(
			req.body,
		);

		const inferenceResults = await emailGenerator.inferEmail({
			firstName,
			lastName,
			companyUrl,
		});

		return res.status(200).send(inferenceResults);
	} catch (err: unknown) {
		if (err instanceof z.ZodError) {
			return res.status(400).send({
				error: "Invalid request body",
				details: err.issues,
			});
		}

		console.error("Email inference failed", err);
		return res.status(500).send({ error: "Unable to infer an email address" });
	}
});

const vitalIntegrations: SnifferIntegration[] = [new SerpClient(apiKey)];
app.get("/health", async (_req, res) => {
	const healthChecks = await Promise.all(
		vitalIntegrations.map((integration) => integration.healthCheck()),
	);

	const response = {
		healthy: healthChecks.filter((check) => check.isHealthy),
		unhealthy: healthChecks.filter((check) => !check.isHealthy),
	};

	return res.status(response.unhealthy.length > 0 ? 503 : 200).send(response);
});

const server = app.listen(serverPortNumber, () => {
	console.log(`app listening on port ${serverPortNumber}`);
});

let shuttingDown = false;

const shutdown = (signal: string) => {
	if (shuttingDown) return;
	shuttingDown = true;

	console.log(`Received ${signal}, shutting down`);

	server.close(async (err) => {
		if (err) {
			console.error(err);
			process.exitCode = 1;
		}

		try {
			await ocrClient.shutdownScheduler();
		} catch (err: unknown) {
			console.error("OCR shutdown failed", err);
			process.exitCode = 1;
		}

		try {
			await websiteFetcher.close();
		} catch (err: unknown) {
			console.error("Browser shutdown failed", err);
			process.exitCode = 1;
		}
	});
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
