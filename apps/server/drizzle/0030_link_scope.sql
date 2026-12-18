UPDATE "oauth_resources"
SET "allowed_scopes" = array_append("allowed_scopes", 'lofit:trips')
WHERE "allowed_scopes" IS NOT NULL AND NOT ('lofit:trips' = ANY("allowed_scopes"));
