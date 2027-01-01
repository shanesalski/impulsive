-- What sort of thing each item is. Left empty, it follows from `kind` (see TYPE in src/store.js).
ALTER TABLE items ADD COLUMN type TEXT CHECK (type IN ('digital','printed','pickup','linkout'));
-- The software tools already on the Software page, so the back office lists them too. They are sold or shared elsewhere.
INSERT INTO items (id, kind, type, name, status, url, created_at) VALUES
 ('data-mask','link','digital','Personal data remover','live','https://apify.com/saucys/pii-sanitizer-mcp','2027-01-01T00:00:00Z'),
 ('site-audit','link','digital','Website checker','live','https://apify.com/saucys/site-audit','2027-01-01T00:00:00Z'),
 ('price-check','link','digital','3D print price checker','draft',NULL,'2027-01-01T00:00:00Z'),
 ('agent-rules','link','digital','AI helper rules template','live','https://github.com/shanesalski/impulsive/tree/main/ai-helper-rules','2027-01-01T00:00:00Z');
