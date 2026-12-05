import z from "zod";
import { WebSearchResult } from "../../types";

export const SerperResult = z.object({
	position: z.number(),
	title: z.string(),
	link: z.string(),
	date: z.string().optional(),
	snippet: z.string().optional(),
}) satisfies z.ZodType<WebSearchResult>;

export const SerperResponseSchema = z.array(SerperResult);
