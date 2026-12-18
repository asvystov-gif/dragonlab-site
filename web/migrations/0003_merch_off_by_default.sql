-- Merch is off by default (leader's decision 18.12.2026): switch it off once; it can be turned on again in admin -> settings.
INSERT INTO settings (key, value) VALUES ('merch_enabled', 'false') ON CONFLICT(key) DO UPDATE SET value = 'false';
