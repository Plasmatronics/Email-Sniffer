import { describe, expect, test } from "vitest";
import { MXRecordRetriever } from "../MXRecordRetriever/MXRecordRetriever.ts";
import { SMTPVerifier } from "./SMTPVerifier.ts";
import { logger } from "../../infrastructure/index.ts";
const fromMailbox = process.env.FROM_MAILBOX;
const ehloHostName = process.env.SMTP_EHLO_HOSTNAME;
const recipient = process.env.SMOKE_TEST_EMAIL ?? "";
if (!recipient)
	logger.warn("Tests skipped because SMOKE_TEST_EMAIL is not provided.");

describe.skipIf(!recipient)("SMTPVerifier smoke tests", () => {
	test("verifies a live SMTP recipient", async () => {
		if (!fromMailbox)
			throw new Error("Missing configuration variable for FROM_MAILBOX");
		if (!ehloHostName)
			throw new Error("Missing configuration variable for SMTP_EHLO_HOSTNAME");
		if (!recipient)
			throw new Error("Missing configuration variable for SMOKE_TEST_EMAIL");

		const mxRecords = await new MXRecordRetriever().findMXRecords(recipient);
		const result = await new SMTPVerifier(fromMailbox, ehloHostName).verify(
			recipient,
			mxRecords,
		);
		console.log({ mxRecords, result });

		expect(["accepted"]).toContain(result.status);
	}, 20_000);
});
