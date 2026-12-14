export enum EmailPattern {
	FirstNameDotLastName = "{firstName}.{lastName}",
	LastNameDotFirstName = "{lastName}.{firstName}",
	FirstInitialDotLastName = "{firstInitial}.{lastName}",
	FirstNameDotLastInitial = "{firstName}.{lastInitial}",
	FirstNameLastName = "{firstName}{lastName}",
	LastNameFirstName = "{lastName}{firstName}",
	FirstInitialLastName = "{firstInitial}{lastName}",
	FirstNameLastInitial = "{firstName}{lastInitial}",
	LastNameFirstInitial = "{lastName}{firstInitial}",
	FirstInitialLastInitial = "{firstInitial}{lastInitial}",
	FirstName = "{firstName}",
	LastName = "{lastName}",
	FirstNameHyphenLastName = "{firstName}-{lastName}",
	FirstNameUnderscoreLastName = "{firstName}_{lastName}",
	Unknown = "unknown",
}

type GenerateEmail = (firstName: string, lastName: string) => string;
export type KnownEmailPattern = Exclude<EmailPattern, EmailPattern.Unknown>;

export const generateEmailLocalPartMap: Record<
	KnownEmailPattern,
	GenerateEmail
> = {
	[EmailPattern.FirstNameDotLastName]: (firstName, lastName) =>
		`${firstName}.${lastName}`,
	[EmailPattern.LastNameDotFirstName]: (firstName, lastName) =>
		`${lastName}.${firstName}`,
	[EmailPattern.FirstInitialDotLastName]: (firstName, lastName) =>
		`${firstName[0]}.${lastName}`,
	[EmailPattern.FirstNameDotLastInitial]: (firstName, lastName) =>
		`${firstName}.${lastName[0]}`,
	[EmailPattern.FirstNameLastName]: (firstName, lastName) =>
		`${firstName}${lastName}`,
	[EmailPattern.LastNameFirstName]: (firstName, lastName) =>
		`${lastName}${firstName}`,
	[EmailPattern.FirstInitialLastName]: (firstName, lastName) =>
		`${firstName[0]}${lastName}`,
	[EmailPattern.FirstNameLastInitial]: (firstName, lastName) =>
		`${firstName}${lastName[0]}`,
	[EmailPattern.LastNameFirstInitial]: (firstName, lastName) =>
		`${lastName}${firstName[0]}`,
	[EmailPattern.FirstInitialLastInitial]: (firstName, lastName) =>
		`${firstName[0]}${lastName[0]}`,
	[EmailPattern.FirstName]: (firstName) => firstName,
	[EmailPattern.LastName]: (_, lastName) => lastName,
	[EmailPattern.FirstNameHyphenLastName]: (firstName, lastName) =>
		`${firstName}-${lastName}`,
	[EmailPattern.FirstNameUnderscoreLastName]: (firstName, lastName) =>
		`${firstName}_${lastName}`,
};

export interface PatternInference {
	email: string;
	pattern: EmailPattern;
	patternEligible: boolean;
}
