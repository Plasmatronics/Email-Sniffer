import {
	CompanyWebsiteCollector,
	DocumentClamper,
	DomainConfidenceScorer,
	DomainFinder,
	DomainAndPatternAggregator,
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
	domainConfidenceScorerConfig,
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
	const domainConfidenceScorer = new DomainConfidenceScorer(
		configurables.domainConfidenceScorerConfig ?? domainConfidenceScorerConfig,
	);
	const webSearcher = new WebSearcher(new SerpClient(apiKey!), {
		queryAddons: configurables.webSearcherQueryAddons ?? webSearcherQueryAddons,
	});
	const companyWebsiteEmailEvidenceCollector = new CompanyWebsiteCollector(
		{ websiteCrawler: websiteEmailCrawler },
		configurables.companyWebsiteCollectionConfig ??
			companyWebsiteCollectionConfig,
	);
	const webSearchEmailEvidenceCollector = new WebSearchCollector(
		{
			websiteCrawler: websiteEmailCrawler,
			webSearcher,
		},
		configurables.webSearcherConfig ?? webSearcherConfig,
	);
	const domainResultAndPatternAggregator = new DomainAndPatternAggregator();
	const smtpVerifier = new SMTPVerifier(fromEmail, ehloHostName);
	const inferredEmailConfidenceScorer = new InferredEmailConfidenceScorer(
		configurables.inferredEmailConfidenceScorerConfig ??
			inferredEmailConfidenceScorerConfig,
	);
	const domainFinder = new DomainFinder(
		companyWebsiteEmailEvidenceCollector,
		domainResultAndPatternAggregator,
		webSearchEmailEvidenceCollector,
		mxRecordRetriever,
		domainConfidenceScorer,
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
