# Email Sniffer

Email Sniffer is a TypeScript service that infers a person's work email address from their name and company website.
It currently combines website and PDF evidence, common email-pattern inference, domain and MX-record checks, and SMTP verification before returning the highest-confidence candidate.

In the very near future, this tool will be hosted and you will be able to create a free account to use it with up to 25 searches daily.
Anything above this will constitute enterprise scale and will require a paid plan.

If you instead want to clone the repo locally follow the below steps.

## Requirements

- Node.js 20 or newer
- npm
- A [SerpApi](https://serpapi.com/search-api) API key
- An email address and EHLO hostname for SMTP verification

## Setup

```bash
git clone https://github.com/Plasmatronics/Email-Sniffer.git
cd Email-Sniffer
npm install
```

Create a .env file and transfer the mocked variables from the example .env to your real .env files, and swapping the mocked variables for real ones:

| Variable                         | Description                                                 |
| -------------------------------- | ----------------------------------------------------------- |
| `FROM_MAILBOX`                   | Mailbox used as the sender during SMTP verification.        |
| `SERP_API_KEY`                   | API key used for web searches through Serp.                 |
| `SMTP_EHLO_HOSTNAME`             | Hostname sent in the SMTP `EHLO` command.                   |
| `SERVER_PORT`                    | Port on which the HTTP server listens.                      |
| `NODE_ENV`                       | Environment setting                                         |
| `LOG_LEVEL`                      | Minimum log level needed to be met to produce log           |
| `RUN_LIVE_BENCHMARK`             | Set to `true` to run live benchmark tests.                  |
| `SMOKE_TEST_EMAIL`               | Email for SMTPVerifier Smoke Testing. `optional`            |
| `SMOKE_TEST_URL`                 | Url for smoke tests. `optional`                             |
| `SMOKE_TEST_FIRST_NAME`          | Url for smoke tests. `optional`                             |
| `SMOKE_TEST_LAST_NAME`           | Url for smoke tests. `optional`                             |
| `PDF_PARSER_SMOKE_TEST_LIVE_URL` | Live PDF URL for PDF parser integration testing. `optional` |
| `TESSERACT_CACHE_PATH`           | path for cache created by tesseract.js (OCR).               |

## Run the server

Start the service:

```bash
npm start
```

## API

### Infer an email address

`POST /email-inferences`

Request Body:

```json
{
	"firstName": "string",
	"lastName": "string",
	"companyUrl": "string"
}
```

An example successful inference returns an object like:

```json
{
	"success": true,
	"inferredEmail": "alice.smith@example.com",
	"confidence": 87,
	"pattern": "{firstName}.{lastName}",
	"catchAll": "not-catch-all"
}
```

If no suitable candidate can be verified, the service returns:

```json
{
	"success": false,
	"reason": "No suitable candidates found"
}
```

### Health check

`GET /health`
Checks integration + internet connectivity.
The endpoint returns `200` when all vital integrations are healthy and `503` otherwise.

## Project structure

- `benchmarks` — Golden datasets and live search-query benchmark tests
- `server.ts` — Express server setup and dependency wiring
- `src/application` — Application-level orchestration, including email generation

- `src/config` — Scripts or vars used for configuration
- `src/crawling` — Website fetching, crawling, and HTML/PDF parsing
- `src/domain` — Domain confidence scoring
- `src/email-inference` — Email-pattern inference and confidence aggregation
- `src/evidence` — Evidence collection from company websites and PDF search
- `src/infrastructure` — Internal Infrastructure, including logging
- `src/integrations` — External service integrations, such as SerpApi
- `src/patterns` — Pattern inference and pattern finders
- `src/processing` — Text chunking, document clamping, and email extraction
- `src/search` — Web search functionality
- `src/types` — Shared TypeScript types
- `src/utils` — Environment loading and reusable URL/email utilities
- `src/verification` — SMTP and MX-record verification

## License

This project is licensed under the ISC License.
