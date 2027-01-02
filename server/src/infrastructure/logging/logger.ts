import pino from "pino";

const printPretty = process.env.LOG_PRETTY === "true";

export const logger = pino({
	level: process.env.LOG_LEVEL ?? "info",
	...(printPretty && {
		transport: {
			target: "pino-pretty",
			options: {
				colorize: true,
				translateTime: "SYS:standard",
			},
		},
	}),
});
