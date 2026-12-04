import net, { type AddressInfo, type Server } from "node:net";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { DomainConfidenceScorer } from "../../domain/DomainConfidenceScorer";
import { DomainResultAndPatternAggregator } from "../../email-inference/DomainResultAndPatternAggregator";
import { DocumentClamper } from "../../processing/DocumentClamper";
import { EmailExtractor } from "../../processing/EmailExtractor";
import {
	CompanyWebsiteCollector,
	WebSearchCollector,
} from "../../evidence/EmailEvidenceCollector";
import { EmailPattern } from "../../shared";
import { EmailPatternInferrer } from "../../email-inference/EmailPatternInferrer";
import { InferredEmailConfidenceScorer } from "../../email-inference/InferredEmailConfidenceScorer";
import { MXRecordRetriever } from "../../verification/MXRecordRetriever";
import { SMTPVerifier } from "../../verification/SMTPVerifier";
import { TextChunker } from "../../processing/TextChunker";
import { WebsiteEmailCrawler } from "../../crawling/WebsiteEmailCrawler";
import type { WebsiteFetcher } from "../../crawling/WebsiteFetcher";
import { HTMLParserStrategy, PDFParserStrategy } from "../../crawling/parsers";
import { EmailGenerator } from "./EmailGenerator";
import { WebSearcher } from "../../search/WebSearcher";
import { SerperClient } from "../../integrations";
import { webSearcherQueryAddons } from "../../config";

const INFERRED_EMAIL_SCORER_CONFIG = {
	passingScore: 1,
	weights: {
		domainWeight: 0,
		patternWeight: 0,
		smtpWeight: 1,
	},
};

describe("EmailGenerator integration", () => {
	let server: Server;
	let createConnectionSpy: ReturnType<typeof vi.spyOn>;

	beforeAll(async () => {
		server = net.createServer((socket) => {
			socket.write("220 localhost ready\r\n");
			let requestBuffer = "";

			socket.on("data", (chunk) => {
				requestBuffer += chunk.toString();
				let lineEnd = requestBuffer.indexOf("\r\n");

				while (lineEnd >= 0) {
					const command = requestBuffer.slice(0, lineEnd);
					requestBuffer = requestBuffer.slice(lineEnd + 2);

					if (command.startsWith("EHLO "))
						socket.write("250-localhost\r\n250 PIPELINING\r\n");
					else if (command.startsWith("MAIL FROM:"))
						socket.write("250 sender ok\r\n");
					else if (command.startsWith("RCPT TO:"))
						socket.write(
							command.includes("emailSnifferCatchAllTestingLocal")
								? "550 mailbox unavailable\r\n"
								: "250 recipient ok\r\n",
						);

					lineEnd = requestBuffer.indexOf("\r\n");
				}
			});
		});

		await new Promise<void>((resolve, reject) => {
			server.once("error", reject);
			server.listen(0, "127.0.0.1", resolve);
		});

		const address = server.address() as AddressInfo;
		const connect = net.createConnection.bind(net);
		createConnectionSpy = vi
			.spyOn(net, "createConnection")
			.mockImplementation((() =>
				connect({
					host: "127.0.0.1",
					port: address.port,
				})) as typeof net.createConnection);
	});

	afterAll(async () => {
		createConnectionSpy.mockRestore();
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
		});
	});

	test("infers a crawled email through a real SMTP verifier", async () => {
		const websiteFetcher: WebsiteFetcher = {
			fetch: vi.fn().mockResolvedValue({
				contentType: "text/html; charset=utf-8",
				data: Buffer.from(`
				<html>
					<body>
						<h1>Contact Alice Smith</h1>
						<p>Email alice.smith@example.com</p>
					</body>
				</html>
				`),
			}),
		};

		const mxRecordRetriever = new MXRecordRetriever();
		vi.spyOn(mxRecordRetriever, "findMXRecords").mockResolvedValue([
			"mx.example.com",
		]);

		const websiteEmailCrawler = new WebsiteEmailCrawler(
			[new HTMLParserStrategy(), new PDFParserStrategy()],
			new EmailExtractor(new TextChunker(), new DocumentClamper()),
			new EmailPatternInferrer(new TextChunker()),
			websiteFetcher,
		);
		const domainConfidenceScorer = new DomainConfidenceScorer();
		const webSearcher = new WebSearcher(
			new SerperClient(process.env.SERPER_API_KEY!),
			{ queryAddons: webSearcherQueryAddons },
		);
		const smtpVerifier = new SMTPVerifier(
			"verification@example.com",
			"localhost",
		);
		const inferredEmailConfidenceScorer = new InferredEmailConfidenceScorer(
			INFERRED_EMAIL_SCORER_CONFIG,
		);

		const generator = new EmailGenerator(
			{
				mxRecordRetriever,
				domainConfidenceScorer,
				smtpVerifier,
				companyWebsiteEmailEvidenceCollector: new CompanyWebsiteCollector(
					{
						websiteCrawler: websiteEmailCrawler,
						domainConfidenceScorer,
					},
					{ numPagesToCrawl: 20 },
				),
				webSearchEmailEvidenceCollector: new WebSearchCollector({
					websiteCrawler: websiteEmailCrawler,
					domainConfidenceScorer,
					webSearcher,
				}),
				domainResultAndPatternAggregator: new DomainResultAndPatternAggregator(
					mxRecordRetriever,
				),
				inferredEmailConfidenceScorer,
			},
			{
				catchAllEmailLocalPart: "emailSnifferCatchAllTestingLocal",
				numDomainsToVerify: 5,
			},
		);

		await expect(
			generator.inferEmail({
				firstName: "alice",
				lastName: "smith",
				companyUrl: "https://example.com",
			}),
		).resolves.toMatchObject({
			success: true,
			pattern: EmailPattern.FirstNameDotLastName,
			inferredEmail: "alice.smith@example.com",
		});
	});
});
