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
export const customers=sqliteTable("demo_customers",{
 id:text("id").primaryKey(),alias:text("alias").notNull(),city:text("city").notNull(),tier:text("tier").notNull(),joined:text("joined").notNull(),
 display:text("display").notNull(),phone:text("phone").notNull(),email:text("email").notNull(),address:text("address").notNull()
});
export const orders=sqliteTable("demo_orders",{
 id:text("id").primaryKey(),customer:text("customer").notNull().references(()=>customers.id),ordered:text("ordered").notNull(),product:text("product").notNull(),english:text("english").notNull(),
 amount:integer("amount").notNull(),state:text("state").notNull(),ticket:text("ticket"),opened:text("opened"),reason:text("reason"),note:text("note"),translation:text("translation"),
 revision:integer("revision").notNull().default(0),stamp:text("stamp")
},t=>[index("demo_customer_orders").on(t.customer)]);
export const changes=sqliteTable("demo_changes",{
 id:text("id").primaryKey(),orderId:text("order_id").notNull().references(()=>orders.id),at:integer("at").notNull(),previous:text("previous").notNull(),current:text("current").notNull(),revision:integer("revision").notNull()
});
export const products=sqliteTable("demo_products",{
 sku:text("sku").primaryKey(),title:text("title").notNull(),category:text("category").notNull(),cents:integer("cents").notNull(),stock:integer("stock").notNull(),
 active:integer("active").notNull(),revision:integer("revision").notNull().default(0),stamp:text("stamp"),updated:integer("updated").notNull()
});
export const favorites=sqliteTable("demo_favorites",{
 key:text("key").primaryKey(),member:text("member").notNull(),sku:text("sku").notNull().references(()=>products.sku)
},t=>[index("demo_member").on(t.member)]);
