import { expect, test } from "bun:test";
import { cleanReplay, isReplay, replayDocument } from "./replay";

test("cleanReplay strips a fence and the page's doctype", () => {
	expect(cleanReplay("```html\n<!DOCTYPE html><p>hi</p>\n```")).toBe(
		"<p>hi</p>",
	);
	expect(cleanReplay("  <html><body>x</body></html> ")).toBe(
		"<html><body>x</body></html>",
	);
});

test("our CSP comes before anything the page writes", () => {
	const doc = replayDocument(
		'<!-- <head> --><html><head><meta http-equiv="Content-Security-Policy" content="default-src *"></head></html>',
		true,
	);
	expect(doc.startsWith("<!doctype html><meta charset")).toBe(true);
	expect(doc.indexOf("default-src 'none'")).toBeLessThan(doc.indexOf("<!--"));
	expect(doc).toContain("script-src 'unsafe-inline'");
	expect(doc).toContain('k4replay:"alive"');
});

test("no-script mode blocks scripts and sends no heartbeat", () => {
	const doc = replayDocument("<p>x</p>", false);
	expect(doc).toContain("script-src 'none'");
	expect(doc).not.toContain("<script>");
});

test("isReplay", () => {
	expect(isReplay("a.html")).toBe(true);
	expect(isReplay("a.htm")).toBe(true);
	expect(isReplay("a.txt", "text/html")).toBe(true);
	expect(isReplay("a.txt", "text/plain")).toBe(false);
});
