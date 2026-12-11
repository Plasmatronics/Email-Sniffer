import {
	CompanyWebsiteCollector,
	DocumentClamper,
	DomainConfidenceScorer,
	DomainResultAndPatternAggregator,
	EmailExtractor,
	EmailGenerator,
	EmailPatternInferrer,
	HTMLParserStrategy,
	InferredEmailConfidenceScorer,
	MXRecordRetriever,
	PDFParserStrategy,
	WebSearchCollector,
	PlaywrightWebsiteFetcher,
	SerpClient,
	SMTPVerifier,
	TextChunker,
	WebSearcher,
	WebsiteEmailCrawler,
} from "../../src";
import {
	companyWebsiteCollectionConfig,
	Configurables,
	emailGeneratorConfig,
	inferredEmailConfidenceScorerConfig,
	loadEnv,
	webSearcherConfig,
	webSearcherQueryAddons,
} from "../../src/config";

const { fromEmail, ehloHostName, apiKey } = loadEnv();

export function createEmailGenerator(
	fetcher: PlaywrightWebsiteFetcher,
	configurables: Partial<Configurables>,
): EmailGenerator {
	const websiteEmailCrawler = new WebsiteEmailCrawler(
		[new HTMLParserStrategy(), new PDFParserStrategy()],
		new EmailExtractor(new TextChunker(), new DocumentClamper()),
		new EmailPatternInferrer(new TextChunker()),
		fetcher,
	);
	const mxRecordRetriever = new MXRecordRetriever();
	const domainConfidenceScorer = new DomainConfidenceScorer();
	const webSearcher = new WebSearcher(new SerpClient(apiKey!), {
		queryAddons: configurables.webSearcherQueryAddons ?? webSearcherQueryAddons,
	});

	return new EmailGenerator(
		{
			mxRecordRetriever,
			domainConfidenceScorer,
			smtpVerifier: new SMTPVerifier(fromEmail, ehloHostName),
			companyWebsiteEmailEvidenceCollector: new CompanyWebsiteCollector(
				{ websiteCrawler: websiteEmailCrawler, domainConfidenceScorer },
				configurables.companyWebsiteCollectionConfig ??
					companyWebsiteCollectionConfig,
			),
			webSearchEmailEvidenceCollector: new WebSearchCollector(
				{
					websiteCrawler: websiteEmailCrawler,
					domainConfidenceScorer,
					webSearcher,
				},
				configurables.webSearcherConfig ?? webSearcherConfig,
			),
			domainResultAndPatternAggregator: new DomainResultAndPatternAggregator(
				mxRecordRetriever,
			),
			inferredEmailConfidenceScorer: new InferredEmailConfidenceScorer(
				configurables.inferredEmailConfidenceScorerConfig ??
					inferredEmailConfidenceScorerConfig,
			),
		},
		configurables.emailGeneratorConfig ?? emailGeneratorConfig,
	);
}
