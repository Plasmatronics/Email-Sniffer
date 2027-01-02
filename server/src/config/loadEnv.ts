/*
Centrlized Place to load env variables and handle errors; dotenv already injected at bootstrapped root.
*/

export interface EnvConfig {
	fromEmail: string;
	ehloHostName: string;
	serverPort: number;
	apiKey: string;
	nodeEnv: string;
	logLevel: string;
	runLiveBenchmark: string;
	tesseractCachePath: string;
	smokeTestEmail?: string;
	smokeTestUrl?: string;
	smokeTestFirstName?: string;
	smokeTestLastName?: string;
	pdfParserSmokeTestLiveUrl?: string;
	logPretty?: boolean;
}

export function loadEnv(): Readonly<EnvConfig> {
	const {
		FROM_MAILBOX: fromEmail,
		SMTP_EHLO_HOSTNAME: ehloHostName,
		SERVER_PORT: serverPort,
		SERP_API_KEY: apiKey,
		LOG_LEVEL: logLevel,
		NODE_ENV: nodeEnv,
		SMOKE_TEST_EMAIL: smokeTestEmail,
		RUN_LIVE_BENCHMARK: runLiveBenchmark,
		SMOKE_TEST_URL: smokeTestUrl,
		SMOKE_TEST_FIRST_NAME: smokeTestFirstName,
		SMOKE_TEST_LAST_NAME: smokeTestLastName,
		PDF_PARSER_SMOKE_TEST_LIVE_URL: pdfParserSmokeTestLiveUrl,
		TESSERACT_CACHE_PATH: tesseractCachePath,
		LOG_PRETTY: logPretty,
	} = process.env;

	if (!fromEmail)
		throw new Error("Missing configuration variable for FROM_MAILBOX");
	if (!ehloHostName)
		throw new Error("Missing configuration variable for SMTP_EHLO_HOSTNAME");
	if (!serverPort)
		throw new Error("Missing configuration variable for SERVER_PORT");
	if (!apiKey)
		throw new Error("Missing configuration variable for SERP_API_KEY");
	if (!nodeEnv) throw new Error("Missing configuration variable for NODE_ENV");
	if (!tesseractCachePath)
		throw new Error("Missing configuration variable for TESSERACT_CACHE_PATH");

	const serverPortNumber = Number(serverPort);
	if (
		!Number.isInteger(serverPortNumber) ||
		serverPortNumber <= 0 ||
		serverPortNumber > 65535
	) {
		throw new Error("Invalid SERVER_PORT");
	}

	return Object.freeze({
		fromEmail,
		ehloHostName,
		serverPort: serverPortNumber,
		apiKey,
		nodeEnv,
		smokeTestUrl,
		smokeTestEmail,
		smokeTestFirstName,
		smokeTestLastName,
		pdfParserSmokeTestLiveUrl,
		logLevel: logLevel ?? "info",
		runLiveBenchmark: runLiveBenchmark ?? "false",
		tesseractCachePath,
		logPretty: Boolean(logPretty ?? "true"),
	});
}
