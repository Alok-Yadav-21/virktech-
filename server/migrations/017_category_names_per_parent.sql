-- A large category tree repeats names under different parents ("Apple" under phones and under laptops), so a name only has to
-- be unique among its siblings. The parent index keeps the sub-category counts quick with thousands of rows.
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_name_key;
CREATE UNIQUE INDEX categories_sibling_name_idx ON categories (COALESCE(parent_id, 0), lower(name));
CREATE INDEX categories_parent_idx ON categories (parent_id);
