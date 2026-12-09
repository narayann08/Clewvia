-- require() edges.
--
-- The parser now follows require() calls to files, the same way it follows
-- imports, and an edge records which of the four it came from. Nothing else in
-- the schema names the kinds: roles and adapters are plain text.
--
-- A value added to an enum can't be used until the transaction that added it
-- commits. This migration only adds it; the next run to store a graph uses it.

alter type public.edge_kind add value if not exists 'require';
