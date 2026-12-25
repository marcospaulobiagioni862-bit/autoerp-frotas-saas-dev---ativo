-- PH-074: Remove duplicate vehicle_tax_calendars table (keep canonical vehicle_tax_calendar from PH-091)
DROP TABLE IF EXISTS vehicle_tax_calendars CASCADE;
