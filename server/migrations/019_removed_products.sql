-- "Delete" on a product takes it out of every list. The row stays so past sales, deliveries and profit still read correctly;
-- this is separate from active = false, which is the admin hiding a product they still want to see.
ALTER TABLE products ADD COLUMN removed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE vape_products ADD COLUMN removed BOOLEAN NOT NULL DEFAULT false;
