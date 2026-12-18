# Browser tests

Run after `./scripts/build-extension.sh`. They need Node and Playwright with Chromium.

```bash
node tests/e2e/websites.test.cjs      # text boxes, rich editors, dictionary, pause
node tests/e2e/google-docs.test.cjs   # Google Docs (options A and B) against a stand-in page
```

`fake-google-docs.html` imitates only the parts of Google Docs the extension
relies on. It is served at a docs.google.com address inside the test browser;
nothing is sent to Google. Passing it does **not** prove that real Docs still
behaves this way. Check that by hand in a real document.
