export type SearchOutput = {
	query: string;
	results: { url: string; title: string; snippet: string; markdown?: string }[];
};
