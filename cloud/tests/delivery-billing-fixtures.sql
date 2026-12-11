\set ON_ERROR_STOP on
INSERT INTO cloud_emr.services(hospital_id,id,name,category,price,"isActive","updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000001','delivery-a','Fictional delivery service A','LABOUR',2500,true,now()),
 ('10000000-0000-4000-8000-000000000002','delivery-b','Fictional delivery service B','LABOUR',3000,true,now());
INSERT INTO cloud_core.delivery_fee_config(hospital_id,delivery_mode,service_id) VALUES
 ('10000000-0000-4000-8000-000000000001','Spontaneous Vaginal Delivery','delivery-a'),
 ('10000000-0000-4000-8000-000000000002','Spontaneous Vaginal Delivery','delivery-b');
-- Synthetic package scenario only; no live customer billing plan edits.
UPDATE cloud_emr.anc_bookings b SET "billingPlan"='ALL_INCLUSIVE' FROM cloud_emr.labour_records r WHERE r.hospital_id=b.hospital_id AND r."ancBookingId"=b.id AND r.hospital_id='10000000-0000-4000-8000-000000000002' AND r.status='DELIVERED';
