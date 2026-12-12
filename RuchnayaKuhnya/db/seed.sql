-- Initial storefront catalog. Safe to run repeatedly.
INSERT INTO products(name,category,description,price_rub,unit,sort_order,active)
SELECT v.name,v.category,v.description,v.price,'кг',v.sort_order,TRUE
FROM (VALUES
 ('Свинина + говядина','Голубцы','Домашние голубцы со свининой и говядиной',650,1),
 ('Свинина + курица','Голубцы','Домашние голубцы со свининой и курицей',550,2),
 ('Свинина','Голубцы','Домашние голубцы со свининой',500,3),
 ('Курица','Голубцы','Домашние голубцы с курицей',500,4),
 ('Ленивые голубцы','Голубцы','Сочные ленивые голубцы',500,5),
 ('Пекинская капуста','Голубцы','Голубцы в пекинской капусте',600,6),
 ('Овощи и грибы','Голубцы','Вегетарианские голубцы с овощами и грибами',500,7)
) AS v(name,category,description,price,sort_order)
WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.name=v.name);