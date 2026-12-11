\set ON_ERROR_STOP on
-- Add a verified fictional replenishment to the disposable opening stock only.
UPDATE cloud_emr.shop_stock SET quantity=quantity+10 WHERE id='stock-a';
UPDATE cloud_emr.cloud_shop_lots SET quantity=quantity+10 WHERE id='lot-a';
UPDATE cloud_emr.shop_stock SET quantity=quantity+4 WHERE id='stock-b';
UPDATE cloud_emr.cloud_shop_lots SET quantity=quantity+4 WHERE id='lot-b';
