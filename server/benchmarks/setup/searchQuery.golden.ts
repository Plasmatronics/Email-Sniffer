export interface GoldenEntry {
	firstName: string;
	lastName: string;
	goldenResults: string[];
}

export const goldenDataSet = new Map<string, GoldenEntry>(
	Object.entries({
		"https://www.grubhub.com": {
			firstName: "Jalen",
			lastName: "Massey",
			goldenResults: ["jalenm@grubhub.com"],
		},
		"https://garnerhealth.com": {
			firstName: "Steven",
			lastName: "Secreti",
			goldenResults: [
				"steven.secreti@garnerhealth.com",
				"steven.secreti@getgarner.com",
			],
		},
		"https://wonder.com": {
			firstName: "Rhea",
			lastName: "Kapoor",
			goldenResults: ["rkapoor@wonder.com"],
		},
		"https://khealth.com": {
			firstName: "Chintan",
			lastName: "Vora",
			goldenResults: ["chintan.vora@khealth.com"],
		},
		"https://fingerprint.com": {
			firstName: "Grace",
			lastName: "Greinke",
			goldenResults: ["grace.greinke@fingerprint.com"],
		},
		"https://toasttab.com": {
			firstName: "kenny",
			lastName: "jean",
			goldenResults: ["kenny.jean@toasttab.com"],
		},
		"https://broadridge.com": {
			firstName: "Christopher",
			lastName: "Riordan",
			goldenResults: ["christopher.riordan@broadridge.com"],
		},
		"https://affirm.com": {
			firstName: "Katie",
			lastName: "Johnsen",
			goldenResults: ["katie.johnsen@affirm.com"],
		},
		"https://andiamogo.com": {
			firstName: "Ben",
			lastName: "Mahon",
			goldenResults: ["ben.mahon@andiamogo.com"],
		},
		"https://apogeetravel.com": {
			firstName: "John",
			lastName: "Kellar",
			goldenResults: ["jkellar@apogeetravel.com"],
		},
		"https://asana.com": {
			firstName: "Heta",
			lastName: "Patel",
			goldenResults: ["hetapatel@asana.com"],
		},
		"https://astrolab.space": {
			firstName: "Freddie",
			lastName: "Norris",
			goldenResults: ["freddie.norris@astrolab.space"],
		},
		"https://atticus.com": {
			firstName: "Nicole",
			lastName: "Ekanayake",
			goldenResults: ["nicole.ekanayake@atticus.com"],
		},
		"https://autodesk.com": {
			firstName: "Samiksha",
			lastName: "Bhasin",
			goldenResults: ["samiksha.bhasin@autodesk.com"],
		},
		"https://betterhelp.com": {
			firstName: "Frankie",
			lastName: "Magner",
			goldenResults: ["frankie.magner@betterhelp.com"],
		},
		"https://bicyclehealth.com": {
			firstName: "Chris",
			lastName: "Norris",
			goldenResults: ["chris.norris@bicyclehealth.com"],
		},
		"https://boldpenguin.com": {
			firstName: "Stephanie",
			lastName: "Lia",
			goldenResults: ["stephanie.lia@boldpenguin.com"],
		},
		"https://chainguard.dev": {
			firstName: "Jane",
			lastName: "Laczek",
			goldenResults: ["jane.laczek@chainguard.dev"],
		},
		"https://discord.com": {
			firstName: "Grace",
			lastName: "Kim",
			goldenResults: ["grace.kim@discord.com"],
		},
		"https://flow.life": {
			firstName: "Sydney",
			lastName: "Gillis",
			goldenResults: ["sgillis@flow.life"],
		},
		"https://frazerjones.com": {
			firstName: "Kevin",
			lastName: "Bigansky",
			goldenResults: ["kevinbigansky@frazerjones.com"],
		},
		"https://janestreet.com": {
			firstName: "McKenna",
			lastName: "Bergamini",
			goldenResults: ["mbergamini@janestreet.com"],
		},
		"https://joinarlo.com": {
			firstName: "Michael",
			lastName: "Dean",
			goldenResults: ["michael.dean@joinarlo.com"],
		},
		"https://kin.com": {
			firstName: "Tim",
			lastName: "Hill",
			goldenResults: ["tim.hill@kin.com"],
		},
		"https://mongodb.com": {
			firstName: "Lauren",
			lastName: "Sokal",
			goldenResults: ["lauren.sokal@mongodb.com"],
		},
		"https://omadahealth.com": {
			firstName: "Chase",
			lastName: "Tenen",
			goldenResults: ["chase.tenen@omadahealth.com"],
		},
		"https://onepay.com": {
			firstName: "Nia",
			lastName: "Jogopulos",
			goldenResults: ["nia.jogopulos@onepay.com"],
		},
		"https://outschool.com": {
			firstName: "Maggie",
			lastName: "Popick",
			goldenResults: ["maggie.popick@outschool.com"],
		},
		"https://permitflow.com": {
			firstName: "Aaron",
			lastName: "Mullenix",
			goldenResults: ["aaron.mullenix@permitflow.com"],
		},
		"https://pinterest.com": {
			firstName: "Lisa",
			lastName: "Bartek",
			goldenResults: ["lbartek@pinterest.com"],
		},
		"https://prompt.io": {
			firstName: "Phil",
			lastName: "Kregel",
			goldenResults: ["philkregel@prompt.io"],
		},
		"https://relativity.com": {
			firstName: "Lorenzo",
			lastName: "Olivares",
			goldenResults: ["lorenzo.olivares@relativity.com"],
		},
		"https://revhive.org": {
			firstName: "Sophie",
			lastName: "Peretz",
			goldenResults: ["sophieperetz@revhive.org"],
		},
		"https://robinhood.com": {
			firstName: "Alexander",
			lastName: "Vaughan",
			goldenResults: ["alexander.vaughan@robinhood.com"],
		},
		"https://samsara.com": {
			firstName: "Lauren",
			lastName: "Churchill",
			goldenResults: ["lauren.churchill@samsara.com"],
		},
		"https://versantmedia.com": {
			firstName: "Gunnar",
			lastName: "Kodas",
			goldenResults: ["gunnar.kodas@versantmedia.com"],
		},
		"https://watershed.com": {
			firstName: "Sophia",
			lastName: "Mourelatos",
			goldenResults: [
				"sophia.mourelatos@watershedclimate.com",
				"sophia.mourelatos@watershed.com",
			],
		},
		"https://www.stock68.com/": {
			firstName: "Steve",
			lastName: "Fan",
			goldenResults: ["steve@stock68.com"],
		},
		"https://paretohealth.com/": {
			firstName: "Muyi",
			lastName: "Ajayi",
			goldenResults: ["muyi.ajayi@paretohealth.com"],
		},
		"https://versemedical.com/": {
			firstName: "Brian",
			lastName: "Giarraputo",
			goldenResults: ["briangiarraputo@versemedical.com"],
		},
		"https://www.tocaroblue.com/": {
			firstName: "Wade",
			lastName: "Chadwick",
			goldenResults: ["wade@tocaroblue.com"],
		},
		"https://www.brunore.com/": {
			firstName: "Steven",
			lastName: "Bruno",
			goldenResults: ["steven@brunore.com"],
		},
		"https://www.1199seiubenefits.org/": {
			firstName: "Uchechi",
			lastName: "Onyenkpa",
			goldenResults: ["uchechi.onyenkpa@1199funds.org"],
		},
		"https://www.londonmet.ac.uk/": {
			firstName: "Christina",
			lastName: "Evwierhoma",
			goldenResults: ["c.evwierhoma@londonmet.ac.uk"],
		},
		"https://blueflame.ai/": {
			firstName: "Zachary",
			lastName: "Bloomstein",
			goldenResults: ["zachary.bloomstein@blueflame.ai"],
		},
		"https://www.bny.com/corporate/global/en.html": {
			firstName: "Jennifer",
			lastName: "Tran",
			goldenResults: ["Jennifer.tran@bny.com"],
		},
		"https://capriholdings.com/": {
			firstName: "Ramona",
			lastName: "Ybarra",
			goldenResults: ["ramona.ybarra@capriholdings.com"],
		},
		"https://www.draper.com/": {
			firstName: "Rory",
			lastName: "McRae",
			goldenResults: ["rmcrae@draper.com"],
		},
		"https://www.cathaypacific.com/cx/en_HK.html": {
			firstName: "Deepika",
			lastName: "Kumar",
			goldenResults: ["deepika_kumar@cathaypacific.com"],
		},
		"https://www.ramp.com/": {
			firstName: "Morgan",
			lastName: "Murphy",
			goldenResults: ["morgan.murphy@ramp.com"],
		},
	}),
);
