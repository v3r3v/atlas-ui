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
