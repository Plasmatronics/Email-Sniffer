import {
	companyWebsiteCollectionConfig,
	Configurables,
	domainConfidenceScorerConfig,
	domainFinderConfig,
	inferredEmailConfidenceScorerConfig,
	smtpPatternFinderConfig,
	ocrPdfExtractionStrategyConfig,
	slidingWindowPatternInferenceStrategyConfig,
	substringSimilarityScorerConfig,
	webSearcherConfig,
	webSearcherQueryAddons,
} from "../../config";
import {
	HTMLParserStrategy,
	OCRExtractionStrategy,
	PDFParserStrategy,
	PlaywrightWebsiteFetcher,
	TextExtractionStrategy,
	WebsiteEmailCrawler,
} from "../../crawling";
import {
	DomainConfidenceScorer,
	DomainFinder,
	SubstringSimilarityScorer,
} from "../../domain";
import {
	DomainAndPatternAggregator,
	InferredEmailConfidenceScorer,
} from "../../email-inference";
import { CompanyWebsiteCollector, WebSearchCollector } from "../../evidence";
import {
	CompromisePeopleFinder,
	DictionaryLookup,
	SerpClient,
	TesseractOCRClient,
} from "../../integrations";
import {
	EmailPatternInferrer,
	PatternFinder,
	SlidingWindowPatternInferenceStrategy,
	SMTPPatternFinder,
	WebPatternFinder,
} from "../../patterns";
import {
	DocumentClamper,
	EmailExtractor,
	LinkExtractor,
	TextChunker,
} from "../../processing";
import { WebSearcher } from "../../search";
import { MXRecordRetriever, SMTPVerifier } from "../../verification";
import { EmailGenerator } from "../EmailGenerator/EmailGenerator";

export class EmailGeneratorFactory {
	constructor(
		private fromEmail: string,
		private elhoHostName: string,
		private apiKey: string,
	) {}

	createEmailGenerator = (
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
		const substringSimilarityScorer = new SubstringSimilarityScorer(
			configurables.substringSimilarityScorerConfig ??
				substringSimilarityScorerConfig,
		);
		const domainConfidenceScorer = new DomainConfidenceScorer(
			substringSimilarityScorer,
			configurables.domainConfidenceScorerConfig ??
				domainConfidenceScorerConfig,
		);
		const webSearcher = new WebSearcher(new SerpClient(this.apiKey), {
			queryAddons:
				configurables.webSearcherQueryAddons ?? webSearcherQueryAddons,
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
		const domainAndPatternAggregator = new DomainAndPatternAggregator();
		const smtpVerifier = new SMTPVerifier(this.fromEmail, this.elhoHostName);
		const inferredEmailConfidenceScorer = new InferredEmailConfidenceScorer(
			configurables.inferredEmailConfidenceScorerConfig ??
				inferredEmailConfidenceScorerConfig,
		);
		const domainFinder = new DomainFinder(
			companyWebsiteEmailEvidenceCollector,
			domainAndPatternAggregator,
			webSearchEmailEvidenceCollector,
			mxRecordRetriever,
			domainConfidenceScorer,
			substringSimilarityScorer,
			configurables.domainFinderConfig ?? domainFinderConfig,
		);
		const patternFinder = new PatternFinder(
			new SMTPPatternFinder(
				smtpVerifier,
				inferredEmailConfidenceScorer,
				configurables.smtpPatternFinderConfig ?? smtpPatternFinderConfig,
			),
			new WebPatternFinder(
				webSearchEmailEvidenceCollector,
				domainAndPatternAggregator,
				smtpVerifier,
				inferredEmailConfidenceScorer,
			),
		);

		return new EmailGenerator(domainFinder, patternFinder);
	};
}
