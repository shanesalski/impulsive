-- Design requests from the website. This is the one table that holds a person's name and email, so answered ones are deleted after 180 days.
CREATE TABLE requests (
  id TEXT PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('product','prototype','software','advice')), due TEXT NOT NULL CHECK (due IN ('none','month','soon')),
  what TEXT NOT NULL, link TEXT, name TEXT NOT NULL, email TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','answered')), answered_at TEXT);
CREATE INDEX requests_status ON requests (status, at);
