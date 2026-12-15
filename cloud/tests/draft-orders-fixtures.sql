\set ON_ERROR_STOP on
INSERT INTO cloud_emr.services(hospital_id,id,name,category,price,"isActive","updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000001','lab-a','Fictional Lab A','LABORATORY',1250.25,true,now()),
 ('10000000-0000-4000-8000-000000000002','lab-b','Fictional Lab B','LABORATORY',2000,true,now()),
 ('10000000-0000-4000-8000-000000000001','lab-inactive','Fictional inactive lab','LABORATORY',100,false,now());
INSERT INTO cloud_emr.drug_items(hospital_id,id,"genericName",form,unit,"sellingPrice","isActive","requiresLoadingDose","updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000001','drug-a','Synthetic item A','OTHER','unit',100,true,false,now()),
 ('10000000-0000-4000-8000-000000000002','drug-b','Synthetic item B','OTHER','unit',200,true,false,now()),
 ('10000000-0000-4000-8000-000000000001','drug-inactive','Synthetic inactive','OTHER','unit',100,false,false,now()),
 ('10000000-0000-4000-8000-000000000001','drug-loading','Synthetic loading regimen','OTHER','unit',100,true,true,now());
