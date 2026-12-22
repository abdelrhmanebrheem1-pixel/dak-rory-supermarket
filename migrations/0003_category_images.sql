-- Store an optional uploaded image for each category.
ALTER TABLE categories ADD COLUMN image TEXT DEFAULT '';
