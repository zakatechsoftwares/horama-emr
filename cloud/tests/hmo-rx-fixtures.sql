\set ON_ERROR_STOP on
INSERT INTO cloud_emr.services(hospital_id,id,name,category,price,"isActive","updatedAt") VALUES('10000000-0000-4000-8000-000000000001','hmo-drug-service-a','Synthetic contractual medication unit','OTHER',300,true,now());
INSERT INTO cloud_emr.cloud_shop_lots(hospital_id,id,drug_id,batch_number,expiry_date,quantity) VALUES('10000000-0000-4000-8000-000000000001','hmo-lot-a','drug-a','SYN-HMO-RX',current_date+365,1);
UPDATE cloud_emr.shop_stock SET quantity=quantity+1 WHERE hospital_id='10000000-0000-4000-8000-000000000001' AND "drugItemId"='drug-a';
