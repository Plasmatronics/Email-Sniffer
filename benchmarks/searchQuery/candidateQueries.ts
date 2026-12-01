const contentQueries = [
	"contact",
	"email",
	"contact email",
	"email address",
	"reach out",
	"inquiries",
	"questions",
];

export const candidateQueryAddons = [
	"filetype:pdf",
	...contentQueries,
	...contentQueries.map((query) => `filetype:pdf ${query}`),
	// The escaped quotes are intentional query syntax for exact-phrase searches.
	// eslint-disable-next-line no-useless-escape
	...contentQueries.map((query) => `filetype:pdf \"${query}\"`),
];
