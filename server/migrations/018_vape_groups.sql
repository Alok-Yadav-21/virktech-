-- Where a vape sits in the shop's vape catalogue, e.g. 'E-Liquids > 5mg > Bar Juice', and the catalogue's order of those groups.
ALTER TABLE vape_products ADD COLUMN group_path TEXT, ADD COLUMN group_order INT;
CREATE INDEX vape_products_group_idx ON vape_products (group_path);
