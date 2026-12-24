import {
	CompanyWebsiteCollector,
	DocumentClamper,
	DomainConfidenceScorer,
	DomainFinder,
	DomainResultAndPatternAggregator,
	EmailExtractor,
	EmailGenerator,
	EmailPatternInferrer,
	HTMLParserStrategy,
	InferredEmailConfidenceScorer,
	MXRecordRetriever,
	PDFParserStrategy,
	PatternFinder,
	PlaywrightWebsiteFetcher,
	SerpClient,
	SMTPPatternFinder,
	SMTPVerifier,
	TextChunker,
	WebPatternFinder,
	WebSearchCollector,
	WebSearcher,
	WebsiteEmailCrawler,
	LinkExtractor,
	OCRExtractionStrategy,
	TesseractOCRClient,
	TextExtractionStrategy,
	SlidingWindowPatternInferenceStrategy,
	DictionaryLookup,
	CompromisePeopleFinder,
} from "../../src";
import {
	companyWebsiteCollectionConfig,
	Configurables,
	domainFinderConfig,
	inferredEmailConfidenceScorerConfig,
	loadEnv,
	ocrPdfExtractionStrategyConfig,
	patternFinderConfig,
	slidingWindowPatternInferenceStrategyConfig,
	webSearcherConfig,
	webSearcherQueryAddons,
} from "../../src/config";

const { fromEmail, ehloHostName, apiKey } = loadEnv();

export const createEmailGenerator = (
	fetcher: PlaywrightWebsiteFetcher,
	ocrClient: TesseractOCRClient,
	configurables: Partial<Configurables>,
): EmailGenerator => {
	const linkExtractor = new LinkExtractor();
	const ocrPdfExtractionStrategy = new OCRExtractionStrategy(
		configurables.ocrPdfExtractionStrategyConfig ??
			ocrPdfExtractionStrategyConfig,
		ocrClient,
		linkExtractor,
	);
	const textPdfExtractionStrategy = new TextExtractionStrategy(linkExtractor);
	const websiteEmailCrawler = new WebsiteEmailCrawler(
		[
			new HTMLParserStrategy(),
			new PDFParserStrategy(
				textPdfExtractionStrategy,
				ocrPdfExtractionStrategy,
			),
		],
		new EmailExtractor(new TextChunker(), new DocumentClamper()),
		new EmailPatternInferrer(new TextChunker(), [
			new SlidingWindowPatternInferenceStrategy(
				configurables.slidingWindowPatternInferenceStrategyConfig ??
					slidingWindowPatternInferenceStrategyConfig,
				new DictionaryLookup(),
				new CompromisePeopleFinder(),
			),
		]),
		fetcher,
	);
	const mxRecordRetriever = new MXRecordRetriever();
	const domainConfidenceScorer = new DomainConfidenceScorer();
	const webSearcher = new WebSearcher(new SerpClient(apiKey!), {
		queryAddons: configurables.webSearcherQueryAddons ?? webSearcherQueryAddons,
	});
	const companyWebsiteEmailEvidenceCollector = new CompanyWebsiteCollector(
		{ websiteCrawler: websiteEmailCrawler, domainConfidenceScorer },
		configurables.companyWebsiteCollectionConfig ??
			companyWebsiteCollectionConfig,
	);
	const webSearchEmailEvidenceCollector = new WebSearchCollector(
		{
			websiteCrawler: websiteEmailCrawler,
			domainConfidenceScorer,
			webSearcher,
		},
		configurables.webSearcherConfig ?? webSearcherConfig,
	);
	const domainResultAndPatternAggregator = new DomainResultAndPatternAggregator(
		mxRecordRetriever,
	);
	const smtpVerifier = new SMTPVerifier(fromEmail, ehloHostName);
	const inferredEmailConfidenceScorer = new InferredEmailConfidenceScorer(
		configurables.inferredEmailConfidenceScorerConfig ??
			inferredEmailConfidenceScorerConfig,
	);
	const domainFinder = new DomainFinder(
		companyWebsiteEmailEvidenceCollector,
		domainResultAndPatternAggregator,
		webSearchEmailEvidenceCollector,
		configurables.domainFinderConfig ?? domainFinderConfig,
	);
	const patternFinder = new PatternFinder(
		new SMTPPatternFinder(
			smtpVerifier,
			inferredEmailConfidenceScorer,
			configurables.patternFinderConfig ?? patternFinderConfig,
		),
		new WebPatternFinder(
			webSearchEmailEvidenceCollector,
			domainResultAndPatternAggregator,
			smtpVerifier,
			inferredEmailConfidenceScorer,
		),
	);

	return new EmailGenerator(domainFinder, patternFinder);
};
