-- Sub-categories: a category may sit under one parent (two levels only, checked in routes/catalogue.js).
-- RESTRICT so a parent that still has sub-categories cannot be deleted by accident.
ALTER TABLE categories ADD COLUMN parent_id INT REFERENCES categories(id) ON DELETE RESTRICT CHECK (parent_id <> id);
