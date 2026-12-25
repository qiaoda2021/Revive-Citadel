import {sqliteTable,integer,text,index} from "drizzle-orm/sqlite-core";
export const events=sqliteTable("guard_events",{
 id:integer("id").primaryKey({autoIncrement:true}),
 at:integer("at").notNull(),
 method:text("method").notNull(),
 resource:text("resource").notNull(),
 status:integer("status").notNull(),
 decision:text("decision").notNull(),
 reason:text("reason").notNull(),
 priority:integer("priority").notNull(),
 wait:integer("wait").notNull()
},t=>[index("guard_event_time").on(t.at)]);
