-- Time to store a large graph.
--
-- Storing replaces a whole graph in one statement: for a repository of a few
-- thousand files, tens of thousands of rows deleted and written. That takes
-- about a second, but every request on the server's key shares the API's
-- 8-second limit, and on a busy moment a re-run of a large repository went
-- past it and failed. The store alone gets the API's longest limit; every
-- other request keeps the default.

alter function public.store_analysis(uuid, uuid, integer, text, jsonb, jsonb, jsonb, jsonb, jsonb, text)
  set statement_timeout = '60s';

notify pgrst, 'reload schema';
