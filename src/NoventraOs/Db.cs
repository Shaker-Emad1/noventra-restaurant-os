using Microsoft.Data.Sqlite;
using System.Text;

static class Db
{
    static string _path = "";

    public static void Init(string path)
    {
        _path = path;
        using var c = Open();
        Exec(c, @"CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS categories(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY AUTOINCREMENT, category_id INTEGER, name TEXT NOT NULL, price REAL DEFAULT 0,
  cost REAL DEFAULT 0, available INTEGER DEFAULT 1, prep_minutes INTEGER DEFAULT 12, sold INTEGER DEFAULT 0, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS tables(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, seats INTEGER DEFAULT 4, zone TEXT DEFAULT 'الصالة الرئيسية', status TEXT DEFAULT 'available');
CREATE TABLE IF NOT EXISTS employees(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, role TEXT DEFAULT 'كاشير', phone TEXT DEFAULT '',
  active INTEGER DEFAULT 1, salary REAL DEFAULT 0, shift_name TEXT DEFAULT 'صباحي');
CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT DEFAULT '', points INTEGER DEFAULT 0,
  visits INTEGER DEFAULT 0, total_spent REAL DEFAULT 0, tier TEXT DEFAULT 'منتظم');
CREATE TABLE IF NOT EXISTS loyalty(id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER, kind TEXT, points INTEGER, note TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS shifts(id INTEGER PRIMARY KEY AUTOINCREMENT, opened_at TEXT, closed_at TEXT, opening_cash REAL DEFAULT 0,
  counted_cash REAL, expected_cash REAL, status TEXT DEFAULT 'open', opened_by TEXT DEFAULT 'admin');
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY AUTOINCREMENT, number INTEGER, type TEXT DEFAULT 'dinein', status TEXT DEFAULT 'open',
  table_id INTEGER, customer_id INTEGER, created_at TEXT, sent_at TEXT, paid_at TEXT, closed_at TEXT,
  subtotal REAL DEFAULT 0, discount REAL DEFAULT 0, service REAL DEFAULT 0, tax REAL DEFAULT 0, total REAL DEFAULT 0,
  payment_method TEXT, shift_id INTEGER, notes TEXT DEFAULT '', driver_id INTEGER, delivery_address TEXT, delivery_zone TEXT,
  delivery_fee REAL DEFAULT 0, delivery_status TEXT);
CREATE TABLE IF NOT EXISTS order_items(id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, product_id INTEGER, name TEXT,
  qty INTEGER DEFAULT 1, unit_price REAL DEFAULT 0, cost REAL DEFAULT 0, notes TEXT DEFAULT '', status TEXT DEFAULT 'new');
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, shift_id INTEGER, method TEXT,
  amount REAL DEFAULT 0, received REAL DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS cash_moves(id INTEGER PRIMARY KEY AUTOINCREMENT, shift_id INTEGER, kind TEXT, amount REAL DEFAULT 0,
  note TEXT DEFAULT '', created_at TEXT);
CREATE TABLE IF NOT EXISTS expenses(id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT, amount REAL DEFAULT 0, note TEXT DEFAULT '',
  shift_id INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS inventory(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, unit TEXT DEFAULT 'كجم',
  qty REAL DEFAULT 0, min_qty REAL DEFAULT 0, cost REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS stock_moves(id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER, kind TEXT, qty REAL DEFAULT 0,
  note TEXT DEFAULT '', created_at TEXT);
CREATE TABLE IF NOT EXISTS product_stock(id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER, item_id INTEGER, qty_per_unit REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS refunds(id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, amount REAL DEFAULT 0, note TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS ix_orders_paid ON orders(paid_at);
CREATE INDEX IF NOT EXISTS ix_items_order ON order_items(order_id);");

        TryAlter(c, "ALTER TABLE order_items ADD COLUMN discount REAL DEFAULT 0");
        TryAlter(c, "ALTER TABLE orders ADD COLUMN refunded REAL DEFAULT 0");
        // repair: cancelled orders that still carry a positive payment (partial pay then cancel)
        // must not leave money in the drawer
        TryAlter(c, @"INSERT INTO payments(order_id,shift_id,method,amount,received,created_at)
            SELECT o.id, p.shift_id, p.method, -SUM(p.amount), 0, datetime('now','localtime')
            FROM orders o JOIN payments p ON p.order_id=o.id
            WHERE o.status='cancelled'
            GROUP BY o.id HAVING SUM(p.amount) > 0.009");
        // repair: refund payments used to be booked on whichever shift was open at refund time.
        // A refund belongs to the shift that took the sale.
        TryAlter(c, "UPDATE payments SET shift_id=(SELECT o.shift_id FROM orders o WHERE o.id=payments.order_id) " +
                    "WHERE amount<0 AND order_id IS NOT NULL AND (SELECT o.shift_id FROM orders o WHERE o.id=payments.order_id) IS NOT NULL " +
                    "AND shift_id IS NOT (SELECT o.shift_id FROM orders o WHERE o.id=payments.order_id)");
        // existing databases: backfill the recipe mapping once
        if (Scalar(c, "SELECT COUNT(*) FROM products") > 0 && Scalar(c, "SELECT COUNT(*) FROM product_stock") == 0)
        {
            var map = new (string product, string item, double qty)[]
            {
                ("برجر لحم","لحم بقري مفروم",0.18),("برجر لحم","دقيق",0.09),("برجر لحم","جبنة موزاريلا",0.03),
                ("بيتزا فرن حطب","دقيق",0.22),("بيتزا فرن حطب","جبنة موزاريلا",0.12),("بيتزا فرن حطب","طماطم",0.10),
                ("باستا طماطم","دقيق",0.15),("باستا طماطم","طماطم",0.12),
                ("ساندويتش مشوي","دقيق",0.08),("ساندويتش مشوي","جبنة موزاريلا",0.04),
                ("دجاج مشوي","دجاج",0.25),("ستيك ريب آي","لحم بقري مفروم",0.30),
                ("قهوة مختصة","قهوة حبوب",0.018),("قهوة مختصة","لبن",0.05),
                ("عصير برتقال فريش","سكر",0.02),("شاي بالنعناع","سكر",0.01),
                ("ميلك شيك فانيليا","لبن",0.20),("ميلك شيك فانيليا","سكر",0.03),
                ("تشيز كيك","دقيق",0.06),("تشيز كيك","سكر",0.04),("أم علي","لبن",0.15),("أم علي","سكر",0.04),
                ("براوني بالشوكولاتة","شوكولاتة",0.05),("براوني بالشوكولاتة","دقيق",0.05),
                ("بطاطس مقلية","بطاطس",0.20),("بطاطس مقلية","زيت قلي",0.03),
                ("سلطة الموسم","طماطم",0.10),("حلقات بصل","بصل",0.12),("حلقات بصل","زيت قلي",0.03),
                ("شوربة عدس","بصل",0.04),("شوربة عدس","زيت قلي",0.01)
            };
            foreach (var r in map)
                Exec(c, $@"INSERT INTO product_stock(product_id,item_id,qty_per_unit)
                    SELECT (SELECT id FROM products WHERE name='{r.product}' LIMIT 1),(SELECT id FROM inventory WHERE name='{r.item}' LIMIT 1),{r.qty.ToString(System.Globalization.CultureInfo.InvariantCulture)}
                    WHERE EXISTS(SELECT 1 FROM products WHERE name='{r.product}') AND EXISTS(SELECT 1 FROM inventory WHERE name='{r.item}')");
        }
        if (Scalar(c, "SELECT COUNT(*) FROM settings") == 0) Seed(c);
    }

    // يرجّع قاعدة البيانات لحالة الديمو النضيفة: يفضّي كل الجداول ويزرع من الأول.
    // البيانات التجريبية اللي Seed بيعملها (منيو، طاولات، فريق، عملاء، مخزون، 14 يوم مبيعات) هي اللي بترجع.
    public static void Reset(string path)
    {
        _path = path;
        using var c = Open();
        var tables = new[]
        {
            "refunds", "stock_moves", "product_stock", "payments", "order_items", "orders",
            "cash_moves", "expenses", "loyalty", "inventory", "customers", "employees",
            "tables", "products", "categories", "shifts", "settings"
        };
        foreach (var t in tables) Exec(c, "DELETE FROM " + t);
        TryAlter(c, "DELETE FROM sqlite_sequence");
        Seed(c);
    }

    static void TryAlter(SqliteConnection c, string sql)
    {
        try { Exec(c, sql); } catch { }
    }

    static SqliteConnection Open()
    {
        var c = new SqliteConnection($"Data Source={_path}");
        c.Open();
        using var cmd = c.CreateCommand();
        cmd.CommandText = "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;";
        cmd.ExecuteNonQuery();
        return c;
    }

    static void Exec(SqliteConnection c, string sql)
    {
        using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        cmd.ExecuteNonQuery();
    }

    static long Scalar(SqliteConnection c, string sql)
    {
        using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        var r = cmd.ExecuteScalar();
        return r is null || r is DBNull ? 0 : Convert.ToInt64(r);
    }

    // ---------- seed ----------
    static void Seed(SqliteConnection c)
    {
        var adminHash = Environment.GetEnvironmentVariable("ADMIN_PASSWORD_HASH") ?? "2YbZGE8iuCuhikbVDpT3tt8qDpIVHi+IiW9uwAvOvfs=";
        var adminSalt = Environment.GetEnvironmentVariable("ADMIN_SALT") ?? "+G6uxPQENxsKqQHhNqVUqQ==";

        var settings = new (string, string)[]
        {
            ("admin_hash", adminHash), ("admin_salt", adminSalt),
            ("restaurant_name", "أوربان بايت"), ("branch", "الفرع الرئيسي · الجيزة"),
            ("service_rate", "12"), ("tax_rate", "14"), ("currency", "ج.م"),
            ("phone", "0100 000 0000"), ("address", "شارع الهرم، الجيزة"),
            ("receipt_footer", "شكرًا لزيارتكم · أوربان بايت"), ("points_rate", "1"),
            ("open_hours", "10:00 - 02:00"), ("delivery_fee", "25")
        };
        foreach (var (k, v) in settings)
            Exec(c, $"INSERT INTO settings(key,value) VALUES('{k}','{v.Replace("'", "''")}')");

        var cats = new (string, int)[] { ("أطباق رئيسية", 1), ("مشروبات", 2), ("حلويات", 3), ("مقبلات", 4) };
        foreach (var (n, s) in cats) Exec(c, $"INSERT INTO categories(name,sort) VALUES('{n}',{s})");

        var products = new (int cat, string name, double price, double cost, int prep)[]
        {
            (1,"برجر لحم",285,118,14),(1,"بيتزا فرن حطب",340,132,16),(1,"باستا طماطم",265,96,12),
            (1,"ساندويتش مشوي",180,68,9),(1,"دجاج مشوي",310,124,18),(1,"ستيك ريب آي",520,236,20),
            (2,"قهوة مختصة",112,28,4),(2,"عصير برتقال فريش",110,34,3),(2,"مياه معدنية",25,6,1),
            (2,"شاي بالنعناع",45,8,3),(2,"ميلك شيك فانيليا",135,42,5),
            (3,"تشيز كيك",165,52,2),(3,"أم علي",145,44,6),(3,"براوني بالشوكولاتة",155,48,2),
            (4,"بطاطس مقلية",95,28,8),(4,"سلطة الموسم",150,42,7),(4,"حلقات بصل",105,32,7),(4,"شوربة عدس",85,22,6)
        };
        int sort = 1;
        foreach (var p in products)
            Exec(c, $"INSERT INTO products(category_id,name,price,cost,available,prep_minutes,sold,sort) VALUES({p.cat},'{p.name}',{p.price},{p.cost},1,{p.prep},0,{sort++})");

        var zones = new (string, int, string)[] { ("طاولة 1",4,"الصالة الرئيسية"),("طاولة 2",2,"الصالة الرئيسية"),("طاولة 3",4,"الصالة الرئيسية"),
            ("طاولة 4",6,"الصالة الرئيسية"),("طاولة 5",2,"الصالة الرئيسية"),("طاولة 6",4,"الصالة الرئيسية"),
            ("طاولة 7",4,"التراس"),("طاولة 8",2,"التراس"),("طاولة 9",6,"التراس"),("طاولة 10",4,"التراس"),
            ("طاولة 11",8,"قاعة العائلات"),("طاولة 12",4,"قاعة العائلات") };
        foreach (var (n, s, z) in zones) Exec(c, $"INSERT INTO tables(name,seats,zone,status) VALUES('{n}',{s},'{z}','available')");

        var staff = new (string, string, string, double, string)[] {
            ("شاكر عماد","مالك","0100 274 5931",0,"صباحي"),("مريم سامي","كاشير","0114 883 6270",7500,"صباحي"),
            ("أحمد فتحي","شيف","0122 519 4408",11000,"صباحي"),("هدى كامل","ويتر","0106 337 9812",6000,"مسائي"),
            ("يوسف ناصر","دليفري","0128 741 5506",5500,"مسائي"),("كريم مصطفى","دليفري","0109 442 7731",5500,"مسائي"),("محمود عز","دليفري","0127 336 1194",5500,"صباحي"),("سلمى عبد الله","محاسب","0111 902 4377",9000,"صباحي") };
        foreach (var (n, r, ph, sal, sh) in staff)
            Exec(c, $"INSERT INTO employees(name,role,phone,active,salary,shift_name) VALUES('{n}','{r}','{ph}',1,{sal},'{sh}')");

        var customers = new (string, string, int, int, double, string)[] {
            ("دينا الشريف","01000000011",1240,34,15860,"مميز"),("هبة محمود","01000000012",980,27,12480,"مميز"),
            ("يوسف ناصر","01000000013",640,19,7930,"منتظم"),("مصطفى علي","01000000014",420,12,5210,"منتظم"),
            ("نورهان سيد","01000000015",310,9,3980,"منتظم"),("كريم فؤاد","01000000016",120,4,1450,"جديد"),
            ("أميرة حسن","01000000017",90,3,980,"جديد"),("طارق سمير","01000000018",210,7,2640,"منتظم") };
        foreach (var (n, ph, pts, vis, spent, tier) in customers)
            Exec(c, $"INSERT INTO customers(name,phone,points,visits,total_spent,tier) VALUES('{n}','{ph}',{pts},{vis},{spent},'{tier}')");

        var inv = new (string, string, double, double, double)[] {
            ("لحم بقري مفروم","كجم",18.5,10,240),("دقيق","كجم",42,20,28),("جبنة موزاريلا","كجم",9,12,190),
            ("طماطم","كجم",26,15,18),("بطاطس","كجم",34,20,22),("دجاج","كجم",11,12,95),
            ("قهوة حبوب","كجم",6.5,8,520),("لبن","لتر",15,10,26),("زيت قلي","لتر",7,10,58),
            ("سكر","كجم",22,10,32),("بصل","كجم",13,8,14),("شوكولاتة","كجم",4,5,310) };
        foreach (var (n, u, q, m, cost) in inv)
            Exec(c, $"INSERT INTO inventory(name,unit,qty,min_qty,cost) VALUES('{n}','{u}',{q},{m},{cost})");

        // product -> ingredient consumption (per sold unit)
        var recipes = new (string product, string item, double qty)[]
        {
            ("برجر لحم","لحم بقري مفروم",0.18),("برجر لحم","دقيق",0.09),("برجر لحم","جبنة موزاريلا",0.03),
            ("بيتزا فرن حطب","دقيق",0.22),("بيتزا فرن حطب","جبنة موزاريلا",0.12),("بيتزا فرن حطب","طماطم",0.10),
            ("باستا طماطم","دقيق",0.15),("باستا طماطم","طماطم",0.12),
            ("ساندويتش مشوي","دقيق",0.08),("ساندويتش مشوي","جبنة موزاريلا",0.04),
            ("دجاج مشوي","دجاج",0.25),("ستيك ريب آي","لحم بقري مفروم",0.30),
            ("قهوة مختصة","قهوة حبوب",0.018),("قهوة مختصة","لبن",0.05),
            ("عصير برتقال فريش","سكر",0.02),("مياه معدنية","سكر",0.0),
            ("شاي بالنعناع","سكر",0.01),("ميلك شيك فانيليا","لبن",0.20),("ميلك شيك فانيليا","سكر",0.03),
            ("تشيز كيك","دقيق",0.06),("تشيز كيك","سكر",0.04),("أم علي","لبن",0.15),("أم علي","سكر",0.04),
            ("براوني بالشوكولاتة","شوكولاتة",0.05),("براوني بالشوكولاتة","دقيق",0.05),
            ("بطاطس مقلية","بطاطس",0.20),("بطاطس مقلية","زيت قلي",0.03),
            ("سلطة الموسم","طماطم",0.10),("حلقات بصل","بصل",0.12),("حلقات بصل","زيت قلي",0.03),
            ("شوربة عدس","بصل",0.04),("شوربة عدس","زيت قلي",0.01)
        };
        foreach (var r in recipes)
            Exec(c, $@"INSERT INTO product_stock(product_id,item_id,qty_per_unit)
                SELECT (SELECT id FROM products WHERE name='{r.product}' LIMIT 1),(SELECT id FROM inventory WHERE name='{r.item}' LIMIT 1),{r.qty.ToString(System.Globalization.CultureInfo.InvariantCulture)}");


        // historical paid orders over the last 14 days so reports and cash tell a story
        var rnd = new Random(20261223);
        var addresses = new[] {
            "شارع الهرم، عمارة 12", "فيصل، برج النخيل، الدور 3", "الدقي، شارع التحرير 44",
            "المهندسين، شارع جامعة الدول 8", "الهرم، شارع الملك فيصل 120", "العجوزة، شارع النيل 21",
            "إمبابة، شارع الوحدة 7", "الطالبية، شارع العشرين 33"
        };
        var deliveryZones = new[] { "الهرم", "فيصل", "الدقي", "المهندسين", "العجوزة", "إمبابة" };
        var fees = new[] { 20, 25, 30, 35 };
        var driverIds = Query(c, "SELECT id FROM employees WHERE role='دليفري'").Select(r => Convert.ToInt64(r["id"])).ToArray();
        var productRows = Query(c, "SELECT id,name,price,cost FROM products");
        var customerIds = Query(c, "SELECT id FROM customers").Select(r => Convert.ToInt64(r["id"])).ToArray();
        var tableIds = Query(c, "SELECT id FROM tables").Select(r => Convert.ToInt64(r["id"])).ToArray();
        string[] methods = { "cash", "cash", "cash", "card", "card", "wallet" };
        string[] types = { "dinein", "dinein", "dinein", "takeaway", "delivery" };
        for (int day = 14; day >= 1; day--)
        {
            var date = DateTime.Today.AddDays(-day);
            int count = 9 + rnd.Next(6);
            for (int k = 0; k < count; k++)
            {
                int hour = rnd.Next(11, 23);
                var at = date.AddHours(hour).AddMinutes(rnd.Next(0, 59));
                string type = types[rnd.Next(types.Length)];
                long? tableId = type == "dinein" ? tableIds[rnd.Next(tableIds.Length)] : null;
                long? custId = rnd.Next(3) == 0 ? customerIds[rnd.Next(customerIds.Length)] : null;
                double subtotal = 0;
                var items = new List<(long id, string name, int qty, double price, double cost)>();
                int lines = 1 + rnd.Next(3);
                for (int l = 0; l < lines; l++)
                {
                    var p = productRows[rnd.Next(productRows.Count)];
                    int qty = 1 + rnd.Next(2);
                    double price = Convert.ToDouble(p["price"]);
                    subtotal += qty * price;
                    items.Add((Convert.ToInt64(p["id"]), p["name"]!.ToString()!, qty, price, Convert.ToDouble(p["cost"])));
                }
                double service = Math.Round(subtotal * 0.12, 2);
                double tax = Math.Round((subtotal + service) * 0.14, 2);
                double total = Math.Round(subtotal + service + tax, 2);
                long number = 1001 + Scalar(c, "SELECT COUNT(*) FROM orders");
                string stamp = at.ToString("yyyy-MM-dd HH:mm:ss");
                bool isDelivery = type == "delivery";
                string addr = isDelivery ? addresses[rnd.Next(addresses.Length)] : null;
                string zone = isDelivery ? deliveryZones[rnd.Next(deliveryZones.Length)] : null;
                int fee = isDelivery ? fees[rnd.Next(fees.Length)] : 0;
                string driver = isDelivery && driverIds.Length > 0 ? driverIds[rnd.Next(driverIds.Length)].ToString() : "NULL";
                Exec(c, $@"INSERT INTO orders(number,type,status,table_id,customer_id,created_at,sent_at,paid_at,closed_at,subtotal,discount,service,tax,total,payment_method,notes,delivery_address,delivery_zone,delivery_fee,delivery_status,driver_id)
                    VALUES({number},'{type}','closed',{(tableId?.ToString() ?? "NULL")},{(custId?.ToString() ?? "NULL")},'{stamp}','{stamp}','{stamp}','{stamp}',{subtotal},0,{service},{tax},{total},'{methods[rnd.Next(methods.Length)]}','',
                    {(isDelivery ? "'" + addr + "'" : "NULL")},{(isDelivery ? "'" + zone + "'" : "NULL")},{(isDelivery ? fee.ToString() : "0")},{(isDelivery ? "'تم التسليم'" : "NULL")},{driver})");
                long orderId = Scalar(c, "SELECT last_insert_rowid()");
                foreach (var it in items)
                    Exec(c, $"INSERT INTO order_items(order_id,product_id,name,qty,unit_price,cost,notes,status) VALUES({orderId},{it.id},'{it.name}',{it.qty},{it.price},{it.cost},'','served')");
                string method = methods[rnd.Next(methods.Length)];
                Exec(c, $"INSERT INTO payments(order_id,shift_id,method,amount,received,created_at) VALUES({orderId},NULL,'{method}',{total},{total},'{stamp}')");
            }
        }

        // a few expenses for the period
        var exp = new (string cat, double amount, string note, int daysAgo)[] {
            ("إيجار",18000,"إيجار شهر ديسمبر",9),("رواتب",62500,"رواتب الفريق",8),("مرافق",4300,"كهرباء ومياه",6),
            ("مشتريات",12600,"خضار ولحوم",4),("تسويق",2800,"حملة إنستجرام",3),("صيانة",1500,"صيانة ماكينة القهوة",2) };
        foreach (var (cat, amount, note, days) in exp)
            Exec(c, $"INSERT INTO expenses(category,amount,note,shift_id,created_at) VALUES('{cat}',{amount},'{note}',NULL,'{DateTime.Today.AddDays(-days):yyyy-MM-dd} 10:00:00')");

        // one shift already closed yesterday
        Exec(c, $@"INSERT INTO shifts(opened_at,closed_at,opening_cash,counted_cash,expected_cash,status,opened_by)
            VALUES('{DateTime.Today.AddDays(-1):yyyy-MM-dd} 10:00:00','{DateTime.Today.AddDays(-1):yyyy-MM-dd} 23:30:00',2000,8420,8400,'closed','admin')");
    }

    // ---------- query helpers ----------
    static SqliteConnection Conn()
    {
        var c = new SqliteConnection($"Data Source={_path}");
        c.Open();
        return c;
    }

    public static List<Dictionary<string, object?>> Query(string sql, List<SqliteParameter>? args = null)
        => Query(null, sql, args);

    static List<Dictionary<string, object?>> Query(SqliteConnection? shared, string sql, List<SqliteParameter>? args = null)
    {
        var c = shared ?? Conn();
        try
        {
            using var cmd = c.CreateCommand();
            cmd.CommandText = sql;
            if (args is not null) foreach (var a in args) cmd.Parameters.Add(new SqliteParameter(a.ParameterName, a.Value));
            using var r = cmd.ExecuteReader();
            var rows = new List<Dictionary<string, object?>>();
            while (r.Read())
            {
                var row = new Dictionary<string, object?>();
                for (int i = 0; i < r.FieldCount; i++) row[r.GetName(i)] = r.IsDBNull(i) ? null : r.GetValue(i);
                rows.Add(row);
            }
            return rows;
        }
        finally { if (shared is null) c.Dispose(); }
    }

    public static Dictionary<string, object?>? One(string sql, List<SqliteParameter>? args = null)
    {
        var rows = Query(sql, args);
        return rows.Count > 0 ? rows[0] : null;
    }

    public static double ScalarDouble(string sql, List<SqliteParameter>? args = null)
    {
        using var c = Conn();
        using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        if (args is not null) foreach (var a in args) cmd.Parameters.Add(new SqliteParameter(a.ParameterName, a.Value));
        var v = cmd.ExecuteScalar();
        return v is null || v is DBNull ? 0 : Convert.ToDouble(v);
    }

    public static long Scalar(string sql, List<SqliteParameter>? args = null)
    {
        using var c = Conn();
        using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        if (args is not null) foreach (var a in args) cmd.Parameters.Add(new SqliteParameter(a.ParameterName, a.Value));
        var v = cmd.ExecuteScalar();
        return v is null || v is DBNull ? 0 : Convert.ToInt64(v);
    }

    public static long Insert(string sql, List<SqliteParameter> args)
    {
        using var c = Conn();
        using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        foreach (var a in args) cmd.Parameters.Add(new SqliteParameter(a.ParameterName, a.Value));
        cmd.ExecuteNonQuery();
        cmd.CommandText = "SELECT last_insert_rowid()";
        cmd.Parameters.Clear();
        return Convert.ToInt64(cmd.ExecuteScalar());
    }

    public static void Exec(string sql, List<SqliteParameter>? args = null)
    {
        using var c = Conn();
        using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        if (args is not null) foreach (var a in args) cmd.Parameters.Add(new SqliteParameter(a.ParameterName, a.Value));
        cmd.ExecuteNonQuery();
    }
}
