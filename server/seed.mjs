// All displayed companies, staff and orders are fictional.
export const customers = [
  'Pine & Field',
  'Orbit Supply',
  'Daybreak Labs',
  'Kiteworks',
  'Acorn Studio',
  'Forma Goods',
  'Copperline',
  'Juniper Co.',
  'Sundial',
  'Wayfinder',
  'Mosaic Works',
  'Vela Systems',
  'Fieldstone',
  'Ember Textiles',
  'Haven & Co.',
  'Cloudwell',
  'Cobalt Press',
  'Vertex Tools',
  'Willow Goods',
  'Parkside',
  'Nexus Retail',
  'Altura Design',
  'Highline',
  'Oak & Reed',
]
export const products = [
  'Studio desk',
  'Cable organizer',
  'Task chair',
  'Monitor arm',
  'Laptop stand',
  'Desk lamp',
  'Filing cabinet',
  'Docking station',
  'Acoustic panel',
  'Standing mat',
  'Side table',
  'Storage box',
]
export const statuses = [
  'Delivered',
  'In transit',
  'Processing',
  'Delivered',
  'Pending',
  'Delivered',
  'In transit',
  'Cancelled',
  'Delivered',
  'Processing',
  'In transit',
]
export const regions = [
  'United States',
  'Germany',
  'Canada',
  'Japan',
  'Australia',
  'United Kingdom',
  'Spain',
  'France',
  'Mexico',
]
export const owners = [
  'Lea Park',
  'Noah Hill',
  'Amir Khan',
  'Ines Silva',
  'Evan Lane',
  'Mia Santos',
  'Owen Reed',
  'Zoe Patel',
]
const literal = (s) => "'" + s.replaceAll("'", "''") + "'"
const choose = (values, expr) =>
  'CASE (' +
  expr +
  ') % ' +
  values.length +
  ' ' +
  values.map((v, i) => 'WHEN ' + i + ' THEN ' + literal(v)).join(' ') +
  ' END'
function seedSelect() {
  const day = '((n-1)/1373)'
  const date = 'CONVERT(char(10),DATEADD(day,-' + day + ",CAST('20261230' as date)),23)"
  return (
    'select n, ' +
    [
      choose(customers, 'n-1+n/17'),
      choose(statuses, 'n-1+n/6'),
      date,
      choose(regions, 'n-1+n/8'),
      choose(products, 'n*7+n/9'),
      '(n*19+n/7)%48+1',
      '(((n % 84900)*7919 % 84900)+3500)/100.0',
      choose(owners, 'n*3+n/11'),
      "''",
      '0',
    ].join(', ') +
    ' from seq'
  )
}
export const fields = [
  'id',
  'customer',
  'status',
  'placed',
  'region',
  'product',
  'quantity',
  'price',
  'owner',
  'notes',
  'revision',
]
const schema = `CREATE TABLE dbo.AtlasOrders(
id int NOT NULL PRIMARY KEY,customer nvarchar(90) NOT NULL,status nvarchar(20) NOT NULL,
placed char(10) NOT NULL,region nvarchar(50) NOT NULL,product nvarchar(90) NOT NULL,
quantity int NOT NULL CHECK(quantity BETWEEN 1 AND 999999),
price decimal(12,2) NOT NULL CHECK(price BETWEEN 0 AND 99999999.99),
owner nvarchar(60) NOT NULL,notes nvarchar(400) NOT NULL,revision int NOT NULL,
amount AS (quantity * price) PERSISTED )`
export const indexes = ['status', 'customer', 'placed', 'amount', 'region'].map(
  (key) => 'CREATE INDEX IX_AtlasOrders_' + key + ' ON AtlasOrders ([' + key + '], id)',
)
export function setupSQL() {
  return `-- Run explicitly with sqlcmd -b. Refuse to reuse an existing database.
USE master
GO
IF DB_ID(N'AtlasTableDemo') IS NOT NULL THROW 50001, 'AtlasTableDemo already exists. No changes made.', 1;
GO
CREATE DATABASE AtlasTableDemo;
GO
USE AtlasTableDemo
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET NOCOUNT ON;
SET XACT_ABORT ON;
${schema};
WITH digit(d) AS (SELECT d FROM (VALUES(0),(1),(2),(3),(4),(5),(6),(7),(8),(9)) AS nums(d)),
seq(n) AS (SELECT a.d+10*b.d+100*c.d+1000*d.d+10000*e.d+100000*f.d+1 FROM digit a CROSS JOIN digit b CROSS JOIN digit c CROSS JOIN digit d CROSS JOIN digit e CROSS JOIN digit f)
INSERT dbo.AtlasOrders(${fields.map((x) => '[' + x + ']').join(',')})
${seedSelect()};
${indexes.join(';\n')};
SELECT COUNT_BIG(*) AS seeded FROM dbo.AtlasOrders;
GO`
}
