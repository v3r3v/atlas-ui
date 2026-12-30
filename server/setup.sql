-- Run explicitly with sqlcmd -b. Refuse to reuse an existing database.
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
CREATE TABLE dbo.AtlasOrders(
id int NOT NULL PRIMARY KEY,customer nvarchar(90) NOT NULL,status nvarchar(20) NOT NULL,
placed char(10) NOT NULL,region nvarchar(50) NOT NULL,product nvarchar(90) NOT NULL,
quantity int NOT NULL CHECK(quantity BETWEEN 1 AND 999999),
price decimal(12,2) NOT NULL CHECK(price BETWEEN 0 AND 99999999.99),
owner nvarchar(60) NOT NULL,notes nvarchar(400) NOT NULL,revision int NOT NULL,
amount AS (quantity * price) PERSISTED );
WITH digit(d) AS (SELECT d FROM (VALUES(0),(1),(2),(3),(4),(5),(6),(7),(8),(9)) AS nums(d)),
seq(n) AS (SELECT a.d+10*b.d+100*c.d+1000*d.d+10000*e.d+100000*f.d+1 FROM digit a CROSS JOIN digit b CROSS JOIN digit c CROSS JOIN digit d CROSS JOIN digit e CROSS JOIN digit f)
INSERT dbo.AtlasOrders([id],[customer],[status],[placed],[region],[product],[quantity],[price],[owner],[notes],[revision])
select n, CASE (n-1+n/17) % 24 WHEN 0 THEN 'Pine & Field' WHEN 1 THEN 'Orbit Supply' WHEN 2 THEN 'Daybreak Labs' WHEN 3 THEN 'Kiteworks' WHEN 4 THEN 'Acorn Studio' WHEN 5 THEN 'Forma Goods' WHEN 6 THEN 'Copperline' WHEN 7 THEN 'Juniper Co.' WHEN 8 THEN 'Sundial' WHEN 9 THEN 'Wayfinder' WHEN 10 THEN 'Mosaic Works' WHEN 11 THEN 'Vela Systems' WHEN 12 THEN 'Fieldstone' WHEN 13 THEN 'Ember Textiles' WHEN 14 THEN 'Haven & Co.' WHEN 15 THEN 'Cloudwell' WHEN 16 THEN 'Cobalt Press' WHEN 17 THEN 'Vertex Tools' WHEN 18 THEN 'Willow Goods' WHEN 19 THEN 'Parkside' WHEN 20 THEN 'Nexus Retail' WHEN 21 THEN 'Altura Design' WHEN 22 THEN 'Highline' WHEN 23 THEN 'Oak & Reed' END, CASE (n-1+n/6) % 11 WHEN 0 THEN 'Delivered' WHEN 1 THEN 'In transit' WHEN 2 THEN 'Processing' WHEN 3 THEN 'Delivered' WHEN 4 THEN 'Pending' WHEN 5 THEN 'Delivered' WHEN 6 THEN 'In transit' WHEN 7 THEN 'Cancelled' WHEN 8 THEN 'Delivered' WHEN 9 THEN 'Processing' WHEN 10 THEN 'In transit' END, CONVERT(char(10),DATEADD(day,-((n-1)/1373),CAST('20261230' as date)),23), CASE (n-1+n/8) % 9 WHEN 0 THEN 'United States' WHEN 1 THEN 'Germany' WHEN 2 THEN 'Canada' WHEN 3 THEN 'Japan' WHEN 4 THEN 'Australia' WHEN 5 THEN 'United Kingdom' WHEN 6 THEN 'Spain' WHEN 7 THEN 'France' WHEN 8 THEN 'Mexico' END, CASE (n*7+n/9) % 12 WHEN 0 THEN 'Studio desk' WHEN 1 THEN 'Cable organizer' WHEN 2 THEN 'Task chair' WHEN 3 THEN 'Monitor arm' WHEN 4 THEN 'Laptop stand' WHEN 5 THEN 'Desk lamp' WHEN 6 THEN 'Filing cabinet' WHEN 7 THEN 'Docking station' WHEN 8 THEN 'Acoustic panel' WHEN 9 THEN 'Standing mat' WHEN 10 THEN 'Side table' WHEN 11 THEN 'Storage box' END, (n*19+n/7)%48+1, (((n % 84900)*7919 % 84900)+3500)/100.0, CASE (n*3+n/11) % 8 WHEN 0 THEN 'Lea Park' WHEN 1 THEN 'Noah Hill' WHEN 2 THEN 'Amir Khan' WHEN 3 THEN 'Ines Silva' WHEN 4 THEN 'Evan Lane' WHEN 5 THEN 'Mia Santos' WHEN 6 THEN 'Owen Reed' WHEN 7 THEN 'Zoe Patel' END, '', 0 from seq;
CREATE INDEX IX_AtlasOrders_status ON AtlasOrders ([status], id);
CREATE INDEX IX_AtlasOrders_customer ON AtlasOrders ([customer], id);
CREATE INDEX IX_AtlasOrders_placed ON AtlasOrders ([placed], id);
CREATE INDEX IX_AtlasOrders_amount ON AtlasOrders ([amount], id);
CREATE INDEX IX_AtlasOrders_region ON AtlasOrders ([region], id);
SELECT COUNT_BIG(*) AS seeded FROM dbo.AtlasOrders;
GO
-- Run once, only on the Atlas demo. Use sparse ranks to avoid renumbering other rows.
USE AtlasTableDemo;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
ALTER TABLE dbo.AtlasOrders ADD manualOrder bigint NULL;
EXEC(N'ALTER TABLE dbo.AtlasOrders ADD sortKey AS (ISNULL(manualOrder,CONVERT(bigint,id)*1000000000)) PERSISTED;');
EXEC(N'CREATE UNIQUE INDEX IX_AtlasOrders_rank ON dbo.AtlasOrders(sortKey);');
COMMIT;
GO
-- Idempotent upgrade for the existing synthetic database.
USE AtlasTableDemo;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.AtlasOrders','U') IS NULL OR COL_LENGTH('dbo.AtlasOrders','manualOrder') IS NULL
  THROW 51000, 'Run the base demo setup first', 1;
IF OBJECT_ID('dbo.AtlasAudit','U') IS NULL
BEGIN
  CREATE TABLE dbo.AtlasAudit(
    eventId bigint IDENTITY PRIMARY KEY, atUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
    actor nvarchar(120) NOT NULL, action nvarchar(32) NOT NULL, orderId int NULL,
    detail nvarchar(max) NOT NULL CHECK(ISJSON(detail)=1)
  );
  CREATE INDEX IX_AtlasAudit_order ON dbo.AtlasAudit(orderId,eventId DESC);
END;
IF OBJECT_ID('dbo.AtlasViews','U') IS NULL
  CREATE TABLE dbo.AtlasViews(
    viewId int IDENTITY PRIMARY KEY, owner nvarchar(120) NOT NULL, team nvarchar(80) NOT NULL,
    name nvarchar(40) NOT NULL, shared bit NOT NULL,
    config nvarchar(max) NOT NULL CHECK(ISJSON(config)=1),
    CONSTRAINT UQ_AtlasView UNIQUE(owner,team,name)
  );
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.AtlasOrders') AND name='IX_AtlasOrders_product')
 CREATE INDEX IX_AtlasOrders_product ON dbo.AtlasOrders(product,id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.AtlasOrders') AND name='IX_AtlasOrders_product_desc')
 CREATE INDEX IX_AtlasOrders_product_desc ON dbo.AtlasOrders(product DESC,id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.AtlasOrders') AND name='IX_AtlasOrders_owner')
 CREATE INDEX IX_AtlasOrders_owner ON dbo.AtlasOrders(owner,id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.AtlasOrders') AND name='IX_AtlasOrders_quantity')
 CREATE INDEX IX_AtlasOrders_quantity ON dbo.AtlasOrders(quantity DESC,id);
COMMIT;
GO
-- Additive upgrade. Apply only to the Atlas sample database.
USE AtlasTableDemo;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.AtlasOrders','U') IS NULL THROW 51000,'Install the synthetic Atlas demo first',1;
IF OBJECT_ID('dbo.AtlasGanttProjects','U') IS NULL
 CREATE TABLE dbo.AtlasGanttProjects(
 projectId int IDENTITY PRIMARY KEY, team nvarchar(80) NOT NULL,region nvarchar(50) NOT NULL,
 revision int NOT NULL,config nvarchar(max) NOT NULL CHECK(ISJSON(config)=1),
 CONSTRAINT UQ_AtlasGanttProjects UNIQUE(team,region));
IF OBJECT_ID('dbo.AtlasGanttTasks','U') IS NULL
BEGIN
 CREATE TABLE dbo.AtlasGanttTasks(
 projectId int NOT NULL REFERENCES dbo.AtlasGanttProjects(projectId),
 taskId nvarchar(90) COLLATE Latin1_General_100_BIN2 NOT NULL,
 pos int NOT NULL, data nvarchar(max) NOT NULL CHECK(ISJSON(data)=1),
 PRIMARY KEY(projectId,taskId));
 CREATE INDEX IX_AtlasGanttTasks_position ON dbo.AtlasGanttTasks(projectId,pos);
END;
IF OBJECT_ID('dbo.AtlasGanttEvents','U') IS NULL
BEGIN
 CREATE TABLE dbo.AtlasGanttEvents(
 eventId bigint IDENTITY PRIMARY KEY,projectId int NOT NULL REFERENCES dbo.AtlasGanttProjects(projectId),
 atUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),actor nvarchar(120) NOT NULL,
 action nvarchar(50) NOT NULL,details nvarchar(max) NOT NULL CHECK(ISJSON(details)=1));
 CREATE INDEX IX_AtlasGanttEvents ON dbo.AtlasGanttEvents(projectId,eventId DESC);
END;
IF OBJECT_ID('dbo.AtlasGanttViews','U') IS NULL
 CREATE TABLE dbo.AtlasGanttViews(
 viewId int IDENTITY PRIMARY KEY,projectId int NOT NULL REFERENCES dbo.AtlasGanttProjects(projectId),
 owner nvarchar(120) NOT NULL, name nvarchar(60) NOT NULL, shared bit NOT NULL,
 layout nvarchar(max) NOT NULL CHECK(ISJSON(layout)=1),CONSTRAINT UQ_AtlasGanttView UNIQUE(projectId,owner,name));
-- Existing projects keep their stable identity, revisions, audit log and views.
IF COL_LENGTH('dbo.AtlasGanttProjects','projectKey') IS NULL
BEGIN
 ALTER TABLE dbo.AtlasGanttProjects ADD projectKey nvarchar(48) NOT NULL CONSTRAINT DF_AtlasProjectKey DEFAULT N'main', stats nvarchar(max) NULL;
 ALTER TABLE dbo.AtlasGanttProjects DROP CONSTRAINT UQ_AtlasGanttProjects;
 EXEC(N'ALTER TABLE dbo.AtlasGanttProjects ADD CONSTRAINT UQ_AtlasGanttProjects UNIQUE(team,region,projectKey)');
END;
IF COL_LENGTH('dbo.AtlasGanttTasks','sectionKey') IS NULL
BEGIN
 ALTER TABLE dbo.AtlasGanttTasks ADD sectionKey nvarchar(90) COLLATE Latin1_General_100_BIN2 NULL;
 EXEC(N'CREATE INDEX IX_AtlasGanttSections ON dbo.AtlasGanttTasks(projectId,sectionKey,pos)');
END;
COMMIT;
GO