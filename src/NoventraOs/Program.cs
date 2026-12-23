using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Data.Sqlite;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(o =>
    {
        o.Cookie.Name = "noventra_auth";
        o.Cookie.HttpOnly = true;
        o.Cookie.SameSite = SameSiteMode.Lax;
        o.ExpireTimeSpan = TimeSpan.FromDays(14);
        o.SlidingExpiration = true;
        o.Events.OnRedirectToLogin = ctx =>
        {
            if (ctx.Request.Path.StartsWithSegments("/api")) { ctx.Response.StatusCode = 401; return Task.CompletedTask; }
            ctx.Response.Redirect(ctx.RedirectUri); return Task.CompletedTask;
        };
    });
builder.Services.AddAuthorization();
builder.Services.AddResponseCompression(o =>
{
    o.EnableForHttps = true;
    o.MimeTypes = new[] { "text/html", "text/css", "application/javascript", "text/javascript", "application/json", "image/svg+xml", "application/xml", "text/plain" };
});
builder.Services.AddOutputCache(o => o.AddPolicy("api", b => b.Expire(TimeSpan.FromSeconds(20))));

var app = builder.Build();

var dataDir = Path.Combine(app.Environment.ContentRootPath, "App_Data");
Directory.CreateDirectory(dataDir);
var dbPath = Path.Combine(dataDir, "noventra.db");
Db.Init(dbPath);

app.UseResponseCompression();
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        var h = ctx.Context.Response.Headers;
        if (ctx.File.Name.EndsWith(".html"))
            h["Cache-Control"] = "no-cache, must-revalidate";
        else if (ctx.File.Name.EndsWith(".webp") || ctx.File.Name.EndsWith(".jpg") || ctx.File.Name.EndsWith(".png"))
            h["Cache-Control"] = "public,max-age=2592000,immutable";
        else
            h["Cache-Control"] = "public,max-age=604800";
    }
});
app.UseOutputCache();
app.UseAuthentication();
app.UseAuthorization();

// ---------- auth ----------
app.MapPost("/api/login", async (HttpContext ctx) =>
{
    var body = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    string user = body.TryGetProperty("username", out var u) ? (u.GetString() ?? "") : "";
    string pass = body.TryGetProperty("password", out var p) ? (p.GetString() ?? "") : "";
    var row = Db.One("SELECT value FROM settings WHERE key='admin_hash'");
    var salt = Db.One("SELECT value FROM settings WHERE key='admin_salt'")?["value"]?.ToString();
    if (row is null || salt is null || user.Trim().ToLower() != "admin" || !Password.Verify(pass, salt, row["value"]!.ToString()!))
        return Results.Json(new { error = "اسم المستخدم أو كلمة المرور غير صحيحة" }, statusCode: 400);
    var claims = new List<Claim> { new(ClaimTypes.Name, "admin"), new(ClaimTypes.Role, "owner") };
    await ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme,
        new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme)));
    return Results.Json(new { ok = true, user = "admin", name = "شاكر عماد" });
});
app.MapPost("/api/logout", async (HttpContext ctx) => { await ctx.SignOutAsync(); return Results.Json(new { ok = true }); });
app.MapGet("/api/me", () => Results.Json(new { user = "admin", name = "شاكر عماد", role = "owner", demo = true }));

// ---------- bootstrap ----------
var api = app.MapGroup("/api"); // demo mode: auth intentionally disabled

api.MapGet("/bootstrap", () => Results.Json(new
{
    restaurant = Db.One("SELECT value FROM settings WHERE key='restaurant_name'")?["value"],
    branch = Db.One("SELECT value FROM settings WHERE key='branch'")?["value"],
    currency = "ج.م",
    service_rate = Num("service_rate"), tax_rate = Num("tax_rate"),
    categories = Db.Query("SELECT id,name,sort FROM categories ORDER BY sort,id"),
    products = Db.Query(@"SELECT p.id,p.category_id,c.name AS category,p.name,p.price,p.cost,p.available,p.prep_minutes,
                          (SELECT COALESCE(SUM(i.qty),0) FROM order_items i JOIN orders o ON o.id=i.order_id
                             WHERE i.product_id=p.id AND o.status IN ('paid','closed')) AS sold,p.sort
                          FROM products p JOIN categories c ON c.id=p.category_id ORDER BY p.sort,p.id"),
    tables = Db.Query("SELECT id,name,seats,zone,status FROM tables ORDER BY id"),
    employees = Db.Query("SELECT id,name,role,phone,active FROM employees ORDER BY id"),
    shift = Shift(),
    stats = new
    {
        open_orders = Db.Scalar("SELECT COUNT(*) FROM orders WHERE status IN ('open','sent','ready','served')"),
        kitchen = Db.Scalar("SELECT COUNT(*) FROM order_items WHERE status IN ('new','preparing')"),
        low_stock = Db.Scalar("SELECT COUNT(*) FROM inventory WHERE qty <= min_qty"),
        tables_busy = Db.Scalar("SELECT COUNT(*) FROM tables WHERE status='occupied'"),
        tables_total = Db.Scalar("SELECT COUNT(*) FROM tables")
    }
}));

// ---------- orders ----------
api.MapGet("/orders", (string? status, string? type) =>
{
    var where = "WHERE 1=1"; var args = new List<SqliteParameter>();
    if (!string.IsNullOrEmpty(status) && status != "all") { where += " AND o.status=@s"; args.Add(new("@s", status)); }
    if (!string.IsNullOrEmpty(type) && type != "all") { where += " AND o.type=@t"; args.Add(new("@t", type)); }
    var rows = Db.Query($@"SELECT o.id,o.number,o.type,o.status,o.table_id,t.name AS table_name,o.customer_id,c.name AS customer_name,
        o.created_at,o.sent_at,o.paid_at,o.closed_at,o.subtotal,o.discount,o.service,o.tax,o.total,o.payment_method,o.shift_id,o.notes,
        (SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id) AS items
        FROM orders o LEFT JOIN tables t ON t.id=o.table_id LEFT JOIN customers c ON c.id=o.customer_id
        {where} ORDER BY o.id DESC LIMIT 200", args);
    return Results.Json(rows);
});

api.MapGet("/orders/{id:long}", (long id) =>
{
    var o = Db.One(@"SELECT o.*,t.name AS table_name,c.name AS customer_name FROM orders o
        LEFT JOIN tables t ON t.id=o.table_id LEFT JOIN customers c ON c.id=o.customer_id WHERE o.id=@id", P(("@id", id)));
    if (o is null) return Results.NotFound();
    o["items"] = Db.Query(@"SELECT i.*,p.name AS product_name FROM order_items i LEFT JOIN products p ON p.id=i.product_id WHERE i.order_id=@id ORDER BY i.id", P(("@id", id)));
    o["paid"] = Db.ScalarDouble("SELECT COALESCE(SUM(amount),0) FROM payments WHERE order_id=@id AND amount > 0", P(("@id", id)));
    o["payments"] = Db.Query("SELECT * FROM payments WHERE order_id=@id ORDER BY id", P(("@id", id)));
    return Results.Json(o);
});

api.MapPost("/orders", async (HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    string type = b.TryGetProperty("type", out var t) ? t.GetString() ?? "dinein" : "dinein";
    long? tableId = b.TryGetProperty("table_id", out var tb) && tb.ValueKind == JsonValueKind.Number ? tb.GetInt64() : null;
    long? customerId = b.TryGetProperty("customer_id", out var cb) && cb.ValueKind == JsonValueKind.Number ? cb.GetInt64() : null;
    string notes = b.TryGetProperty("notes", out var nb) ? nb.GetString() ?? "" : "";
    var shift = Shift();
    if (shift is null) return Results.Json(new { error = "لازم تفتح وردية الأول" }, statusCode: 400);
    if (type != "dinein" && type != "takeaway" && type != "delivery") return Results.Json(new { error = "نوع طلب غير معروف" }, statusCode: 400);
    if (type == "dinein" && tableId is null) return Results.Json(new { error = "طلب الصالة لازم يكون على طاولة" }, statusCode: 400);
    if (tableId is not null && Db.Scalar("SELECT COUNT(*) FROM tables WHERE id=@t", P(("@t", tableId))) == 0)
        return Results.Json(new { error = "الطاولة غير موجودة" }, statusCode: 400);
    if (tableId is not null)
    {
        long busy = Db.Scalar("SELECT COUNT(*) FROM orders WHERE table_id=@t AND status IN ('open','sent','ready','served')", P(("@t", tableId)));
        if (busy > 0) return Results.Json(new { error = "الطاولة مشغولة بطلب مفتوح" }, statusCode: 400);
    }
    long number = 1001 + Db.Scalar("SELECT COUNT(*) FROM orders");
    long id = Db.Insert(@"INSERT INTO orders(number,type,status,table_id,customer_id,created_at,notes,shift_id,subtotal,discount,service,tax,total)
        VALUES(@n,@t,'open',@tb,@c,@now,@no,@sh,0,0,0,0,0)",
        P(("@n", number), ("@t", type), ("@tb", tableId), ("@c", customerId), ("@now", Now()), ("@no", notes), ("@sh", shift["id"])));
    if (tableId is not null && type == "dinein") Db.Exec("UPDATE tables SET status='occupied' WHERE id=@id", P(("@id", tableId)));
    return Results.Json(new { id, number });
});

api.MapPost("/orders/{id:long}/items", async (long id, HttpContext ctx) =>
{
    var gate = OrderGate(id); if (gate is not null) return gate;
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    long productId = b.GetProperty("product_id").GetInt64();
    int qty = b.TryGetProperty("qty", out var q) ? Math.Max(1, q.GetInt32()) : 1;
    string notes = b.TryGetProperty("notes", out var n) ? n.GetString() ?? "" : "";
    var prod = Db.One("SELECT id,name,price,cost,available FROM products WHERE id=@id", P(("@id", productId)));
    if (prod is null) return Results.BadRequest(new { error = "الصنف غير موجود" });
    if (Convert.ToInt64(prod["available"]) == 0) return Results.Json(new { error = "الصنف خلص" }, statusCode: 400);
    var shortage = StockShortage(productId, qty);
    if (shortage is not null) return Results.Json(new { error = shortage }, statusCode: 400);
    var existing = Db.One("SELECT id,qty FROM order_items WHERE order_id=@o AND product_id=@p AND status='new' AND notes=@n",
        P(("@o", id), ("@p", productId), ("@n", notes)));
    if (existing is not null)
        Db.Exec("UPDATE order_items SET qty=qty+@q WHERE id=@id", P(("@q", qty), ("@id", existing["id"])));
    else
        Db.Insert(@"INSERT INTO order_items(order_id,product_id,name,qty,unit_price,cost,notes,status) VALUES(@o,@p,@n,@q,@u,@c,@no,'new')",
            P(("@o", id), ("@p", productId), ("@n", prod["name"]), ("@q", qty), ("@u", prod["price"]), ("@c", prod["cost"]), ("@no", notes)));
    Recalc(id);
    return Results.Json(new { ok = true });
});

api.MapPatch("/orders/{id:long}/items/{itemId:long}", async (long id, long itemId, HttpContext ctx) =>
{
    var gate = OrderGate(id); if (gate is not null) return gate;
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    if (b.TryGetProperty("qty", out var q))
    {
        int v = q.GetInt32();
        if (v <= 0) Db.Exec("DELETE FROM order_items WHERE id=@id AND order_id=@o", P(("@id", itemId), ("@o", id)));
        else Db.Exec("UPDATE order_items SET qty=@q WHERE id=@id AND order_id=@o", P(("@q", v), ("@id", itemId), ("@o", id)));
    }
    if (b.TryGetProperty("notes", out var n))
        Db.Exec("UPDATE order_items SET notes=@n WHERE id=@id AND order_id=@o", P(("@n", n.GetString() ?? ""), ("@id", itemId), ("@o", id)));
    if (b.TryGetProperty("discount", out var dv))
    {
        var it = Db.One("SELECT qty,unit_price FROM order_items WHERE id=@id AND order_id=@o", P(("@id", itemId), ("@o", id)));
        if (it is null) return Results.NotFound();
        double lineTotal = Convert.ToDouble(it["qty"]) * Convert.ToDouble(it["unit_price"]);
        double d = Math.Max(0, dv.GetDouble());
        if (d > lineTotal) return Results.Json(new { error = "الخصم أكبر من قيمة الصنف" }, statusCode: 400);
        Db.Exec("UPDATE order_items SET discount=@d WHERE id=@id AND order_id=@o", P(("@d", d), ("@id", itemId), ("@o", id)));
    }
    Recalc(id);
    return Results.Json(new { ok = true });
});

api.MapDelete("/orders/{id:long}/items/{itemId:long}", (long id, long itemId) =>
{
    var gate = OrderGate(id); if (gate is not null) return gate;
    Db.Exec("DELETE FROM order_items WHERE id=@id AND order_id=@o", P(("@id", itemId), ("@o", id)));
    Recalc(id); return Results.Json(new { ok = true });
});

api.MapPost("/orders/{id:long}/discount", async (long id, HttpContext ctx) =>
{
    var gate = OrderGate(id); if (gate is not null) return gate;
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    double d = b.TryGetProperty("discount", out var v) ? v.GetDouble() : 0;
    double itemsTotal = Db.ScalarDouble("SELECT COALESCE(SUM(qty*unit_price - COALESCE(discount,0)),0) FROM order_items WHERE order_id=@id", P(("@id", id)));
    if (d < 0) return Results.Json(new { error = "الخصم لا يكون سالب" }, statusCode: 400);
    if (d >= itemsTotal) return Results.Json(new { error = "الخصم لازم يقل عن مجموع الأصناف" }, statusCode: 400);
    Db.Exec("UPDATE orders SET discount=@d WHERE id=@id", P(("@d", d), ("@id", id)));
    Recalc(id);
    return Results.Json(new { ok = true });
});

api.MapPost("/orders/{id:long}/send", (long id) =>
{
    var gate = OrderGate(id); if (gate is not null) return gate;
    var o = Db.One("SELECT * FROM orders WHERE id=@id", P(("@id", id)));
    if (o is null) return Results.NotFound();
    if (Convert.ToString(o["status"]) != "open") return Results.Json(new { error = "الطلب مش مفتوح" }, statusCode: 400);
    if (Db.Scalar("SELECT COUNT(*) FROM order_items WHERE order_id=@id", P(("@id", id))) == 0)
        return Results.Json(new { error = "مفيش أصناف في الطلب" }, statusCode: 400);
    Db.Exec("UPDATE orders SET status='sent', sent_at=@now WHERE id=@id", P(("@now", Now()), ("@id", id)));
    return Results.Json(new { ok = true });
});

api.MapPost("/orders/{id:long}/pay", async (long id, HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    string method = b.TryGetProperty("method", out var m) ? m.GetString() ?? "cash" : "cash";
    if (method != "cash" && method != "card" && method != "wallet")
        return Results.Json(new { error = "طريقة دفع غير معروفة" }, statusCode: 400);
    var o = Db.One("SELECT * FROM orders WHERE id=@id", P(("@id", id)));
    if (o is null) return Results.NotFound();
    string st = Convert.ToString(o["status"]) ?? "";
    if (st is "paid" or "closed" or "refunded") return Results.Json(new { error = "الطلب متحاسب قبل كده" }, statusCode: 400);
    if (st == "cancelled") return Results.Json(new { error = "الطلب ملغي" }, statusCode: 400);
    var shift = Shift();
    if (shift is null) return Results.Json(new { error = "لازم تفتح وردية قبل التحصيل" }, statusCode: 400);
    double total = Convert.ToDouble(o["total"]);
    if (total <= 0) return Results.Json(new { error = "إجمالي الطلب صفر" }, statusCode: 400);
    double alreadyPaid = Db.ScalarDouble("SELECT COALESCE(SUM(amount),0) FROM payments WHERE order_id=@id AND amount > 0", P(("@id", id)));
    double remaining = Math.Round(total - alreadyPaid, 2);
    if (remaining <= 0.009) return Results.Json(new { error = "الطلب متحاسب بالكامل" }, statusCode: 400);
    double amount = b.TryGetProperty("amount", out var av) && av.ValueKind == JsonValueKind.Number ? Math.Round(av.GetDouble(), 2) : remaining;
    if (amount <= 0) return Results.Json(new { error = "المبلغ لازم يكون أكبر من صفر" }, statusCode: 400);
    if (amount > remaining + 0.009) return Results.Json(new { error = "المبلغ أكبر من المتبقي" }, statusCode: 400);
    double received = b.TryGetProperty("received", out var rv) && rv.ValueKind == JsonValueKind.Number ? rv.GetDouble() : 0;
    if (method == "cash" && received > 0 && received + 0.009 < amount)
        return Results.Json(new { error = "المستلم أقل من المطلوب" }, statusCode: 400);
    Db.Insert("INSERT INTO payments(order_id,shift_id,method,amount,received,created_at) VALUES(@o,@s,@m,@a,@r,@now)",
        P(("@o", id), ("@s", shift["id"]), ("@m", method), ("@a", amount), ("@r", received), ("@now", Now())));
    double paid = alreadyPaid + amount;
    double change = 0;
    bool complete = paid >= total - 0.009;
    if (complete)
    {
        Db.Exec("UPDATE orders SET status='paid', payment_method=@m, paid_at=@now WHERE id=@id", P(("@m", method), ("@now", Now()), ("@id", id)));
        double cashIn = Db.ScalarDouble("SELECT COALESCE(SUM(received),0) FROM payments WHERE order_id=@id AND method='cash'", P(("@id", id)));
        change = Math.Max(0, Math.Round(cashIn - total, 2));
        DeductStock(id, Convert.ToInt64(o["number"]));
        if (o["table_id"] is not null) Db.Exec("UPDATE tables SET status='cleaning' WHERE id=@id", P(("@id", o["table_id"])));
        if (o["customer_id"] is not null)
        {
            long cid = Convert.ToInt64(o["customer_id"]);
            Db.Exec("UPDATE customers SET visits=visits+1, total_spent=total_spent+@t, points=points+@p WHERE id=@id",
                P(("@t", total), ("@p", Math.Floor(total / 10)), ("@id", cid)));
            Db.Insert("INSERT INTO loyalty(customer_id,kind,points,note,created_at) VALUES(@c,'earn',@p,'نقاط من طلب',@now)",
                P(("@c", cid), ("@p", Math.Floor(total / 10)), ("@now", Now())));
        }
    }
    return Results.Json(new { ok = true, paid, remaining = Math.Max(0, Math.Round(total - paid, 2)), change, total, complete });
});

api.MapPost("/orders/{id:long}/refund", async (long id, HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    var o = Db.One("SELECT * FROM orders WHERE id=@id", P(("@id", id)));
    if (o is null) return Results.NotFound();
    string st = Convert.ToString(o["status"]) ?? "";
    if (st is not ("paid" or "closed" or "refunded")) return Results.Json(new { error = "الاسترجاع على طلب مدفوع بس" }, statusCode: 400);
    double total = Convert.ToDouble(o["total"]);
    double refunded = Convert.ToDouble(o["refunded"]);
    double left = Math.Round(total - refunded, 2);
    if (left <= 0.009) return Results.Json(new { error = "الطلب مسترجع بالكامل" }, statusCode: 400);
    double amount = b.TryGetProperty("amount", out var av) && av.ValueKind == JsonValueKind.Number ? Math.Round(av.GetDouble(), 2) : left;
    if (amount <= 0) return Results.Json(new { error = "مبلغ الاسترجاع لازم يكون أكبر من صفر" }, statusCode: 400);
    if (amount > left + 0.009) return Results.Json(new { error = "مبلغ الاسترجاع أكبر من المتبقي" }, statusCode: 400);
    string note = b.TryGetProperty("note", out var nv) ? nv.GetString() ?? "" : "";
    string method = Db.One("SELECT method FROM payments WHERE order_id=@id AND amount > 0 ORDER BY id DESC LIMIT 1", P(("@id", id)))?["method"]?.ToString() ?? "cash";
    // الاسترجاع يخص الوردية اللي البيع حصل فيها، مش الوردية اللي بنسترجع فيها.
    object? origShift = o["shift_id"];
    var curShift = Shift();
    object? target = origShift is not null ? origShift : (curShift is null ? null : curShift["id"]);
    bool targetClosed = false;
    if (target is not null)
        targetClosed = Convert.ToString(Db.One("SELECT status FROM shifts WHERE id=@id", P(("@id", target)))?["status"]) == "closed";
    Db.Insert("INSERT INTO refunds(order_id,amount,note,created_at) VALUES(@o,@a,@n,@now)", P(("@o", id), ("@a", amount), ("@n", note), ("@now", Now())));
    Db.Insert("INSERT INTO payments(order_id,shift_id,method,amount,received,created_at) VALUES(@o,@s,@m,@a,0,@now)",
        P(("@o", id), ("@s", target), ("@m", method), ("@a", -amount), ("@now", Now())));
    Db.Exec("UPDATE orders SET refunded=refunded+@a WHERE id=@id", P(("@a", amount), ("@id", id)));
    bool full = amount >= left - 0.009;
    if (full)
    {
        Db.Exec("UPDATE orders SET status='refunded' WHERE id=@id", P(("@id", id)));
        RestoreStock(id, Convert.ToInt64(o["number"]));
    }
    return Results.Json(new
    {
        ok = true,
        refunded = refunded + amount,
        remaining = Math.Max(0, Math.Round(total - refunded - amount, 2)),
        full,
        shift_id = target,
        prior_shift = targetClosed,
        note_msg = targetClosed ? "اتسجل كتعديل على وردية مقفولة، مش على الوردية الحالية" : "اتسجل على الوردية اللي البيع حصل فيها"
    });
});

api.MapPost("/orders/{id:long}/close", (long id) =>
{
    Db.Exec("UPDATE orders SET status='closed', closed_at=@now WHERE id=@id", P(("@now", Now()), ("@id", id)));
    return Results.Json(new { ok = true });
});

api.MapPost("/orders/{id:long}/cancel", (long id) =>
{
    var o = Db.One("SELECT table_id,status FROM orders WHERE id=@id", P(("@id", id)));
    if (o is null) return Results.NotFound();
    string st = Convert.ToString(o["status"]) ?? "";
    if (st is "paid" or "closed" or "refunded") return Results.Json(new { error = "الطلب مدفوع، اعمل استرجاع بدل الإلغاء" }, statusCode: 400);
    if (st == "cancelled") return Results.Json(new { error = "الطلب ملغي بالفعل" }, statusCode: 400);
    // إلغاء طلب اتحصّل منه جزء: لازم نرجّع التحصيل في نفس الوردية، وإلا الكاش يفضل زايد في الدرج.
    double paid = Db.ScalarDouble("SELECT COALESCE(SUM(amount),0) FROM payments WHERE order_id=@id", P(("@id", id)));
    if (paid > 0.009)
    {
        var last = Db.One("SELECT shift_id,method FROM payments WHERE order_id=@id AND amount>0 ORDER BY id DESC LIMIT 1", P(("@id", id)));
        Db.Insert("INSERT INTO payments(order_id,shift_id,method,amount,received,created_at) VALUES(@o,@s,@m,@a,0,@now)",
            P(("@o", id), ("@s", last?["shift_id"]), ("@m", last?["method"] ?? "cash"), ("@a", -paid), ("@now", Now())));
    }
    Db.Exec("UPDATE orders SET status='cancelled' WHERE id=@id", P(("@id", id)));
    if (o?["table_id"] is not null) Db.Exec("UPDATE tables SET status='available' WHERE id=@id", P(("@id", o["table_id"])));
    return Results.Json(new { ok = true, reversed = Math.Max(0, paid) });
});

api.MapPost("/orders/{id:long}/transfer", async (long id, HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    long tableId = b.GetProperty("table_id").GetInt64();
    var o = Db.One("SELECT table_id FROM orders WHERE id=@id", P(("@id", id)));
    if (o?["table_id"] is not null) Db.Exec("UPDATE tables SET status='available' WHERE id=@id", P(("@id", o["table_id"])));
    Db.Exec("UPDATE orders SET table_id=@t, type='dinein' WHERE id=@id", P(("@t", tableId), ("@id", id)));
    Db.Exec("UPDATE tables SET status='occupied' WHERE id=@t", P(("@t", tableId)));
    return Results.Json(new { ok = true });
});

api.MapPost("/orders/{id:long}/merge", async (long id, HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    if (!b.TryGetProperty("from_order_id", out var fv)) return Results.Json(new { error = "محتاج رقم الطلب اللي هيتدمج" }, statusCode: 400);
    long fromId = fv.GetInt64();
    if (fromId == id) return Results.Json(new { error = "مش ممكن تدمج الطلب في نفسه" }, statusCode: 400);
    var src = Db.One("SELECT * FROM orders WHERE id=@id", P(("@id", fromId)));
    var dst = Db.One("SELECT * FROM orders WHERE id=@id", P(("@id", id)));
    if (src is null || dst is null) return Results.NotFound();
    string ss = Convert.ToString(src["status"]) ?? "", ds = Convert.ToString(dst["status"]) ?? "";
    if (ss is "paid" or "closed" or "refunded" or "cancelled") return Results.Json(new { error = "الطلب المصدر مقفول" }, statusCode: 400);
    if (ds is "paid" or "closed" or "refunded" or "cancelled") return Results.Json(new { error = "الطلب الهدف مقفول" }, statusCode: 400);
    Db.Exec("UPDATE order_items SET order_id=@to WHERE order_id=@from", P(("@to", id), ("@from", fromId)));
    Db.Exec("UPDATE orders SET status='cancelled', notes=COALESCE(notes,'')||' [مدموج في #'||@n||']' WHERE id=@from", P(("@n", dst["number"]), ("@from", fromId)));
    if (src["table_id"] is not null) Db.Exec("UPDATE tables SET status='available' WHERE id=@id", P(("@id", src["table_id"])));
    Recalc(id);
    return Results.Json(new { ok = true, into = dst["number"] });
});

// ---------- kitchen ----------
api.MapGet("/kitchen", () =>
{
    var orders = Db.Query(@"SELECT o.id,o.number,o.type,o.table_id,t.name AS table_name,o.created_at,o.sent_at,o.notes,o.status
        FROM orders o LEFT JOIN tables t ON t.id=o.table_id
        WHERE o.status IN ('sent','ready') ORDER BY o.sent_at, o.id");
    foreach (var o in orders)
        o["items"] = Db.Query("SELECT id,name,qty,notes,status FROM order_items WHERE order_id=@id ORDER BY id", P(("@id", o["id"])));
    return Results.Json(orders);
});

api.MapPost("/kitchen/items/{itemId:long}/status", async (long itemId, HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    string st = b.GetProperty("status").GetString() ?? "preparing";
    Db.Exec("UPDATE order_items SET status=@s WHERE id=@id", P(("@s", st), ("@id", itemId)));
    var orderId = Db.One("SELECT order_id FROM order_items WHERE id=@id", P(("@id", itemId)))?["order_id"];
    if (orderId is not null)
    {
        long total = Db.Scalar("SELECT COUNT(*) FROM order_items WHERE order_id=@o", P(("@o", orderId)));
        long ready = Db.Scalar("SELECT COUNT(*) FROM order_items WHERE order_id=@o AND status='ready'", P(("@o", orderId)));
        if (total > 0 && ready == total) Db.Exec("UPDATE orders SET status='ready' WHERE id=@o AND status='sent'", P(("@o", orderId)));
    }
    return Results.Json(new { ok = true });
});

api.MapPost("/kitchen/orders/{id:long}/ready", (long id) =>
{
    Db.Exec("UPDATE order_items SET status='ready' WHERE order_id=@id AND status IN ('new','preparing')", P(("@id", id)));
    Db.Exec("UPDATE orders SET status='ready' WHERE id=@id", P(("@id", id)));
    return Results.Json(new { ok = true });
});

api.MapPost("/orders/{id:long}/serve", (long id) =>
{
    Db.Exec("UPDATE order_items SET status='served' WHERE order_id=@id", P(("@id", id)));
    Db.Exec("UPDATE orders SET status='served' WHERE id=@id", P(("@id", id)));
    return Results.Json(new { ok = true });
});

// ---------- tables ----------
api.MapGet("/tables", () =>
{
    var rows = Db.Query(@"SELECT t.*, (SELECT o.id FROM orders o WHERE o.table_id=t.id AND o.status IN ('open','sent','ready','served') ORDER BY o.id DESC LIMIT 1) AS order_id,
        (SELECT o.number FROM orders o WHERE o.table_id=t.id AND o.status IN ('open','sent','ready','served') ORDER BY o.id DESC LIMIT 1) AS order_number,
        (SELECT o.total FROM orders o WHERE o.table_id=t.id AND o.status IN ('open','sent','ready','served') ORDER BY o.id DESC LIMIT 1) AS order_total,
        (SELECT o.created_at FROM orders o WHERE o.table_id=t.id AND o.status IN ('open','sent','ready','served') ORDER BY o.id DESC LIMIT 1) AS order_at
        FROM tables t ORDER BY t.id");
    return Results.Json(rows);
});

api.MapPost("/tables/{id:long}/status", async (long id, HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    string st = b.GetProperty("status").GetString() ?? "available";
    Db.Exec("UPDATE tables SET status=@s WHERE id=@id", P(("@s", st), ("@id", id)));
    return Results.Json(new { ok = true });
});

api.MapPost("/tables", async (HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    string tname = (b.TryGetProperty("name", out var tn) ? tn.GetString() ?? "" : "").Trim();
    if (tname.Length == 0) return Results.Json(new { error = "اسم الطاولة مطلوب" }, statusCode: 400);
    long id = Db.Insert("INSERT INTO tables(name,seats,zone,status) VALUES(@n,@s,@z,'available')",
        P(("@n", b.GetProperty("name").GetString()), ("@s", b.TryGetProperty("seats", out var s) ? s.GetInt32() : 4),
          ("@z", b.TryGetProperty("zone", out var z) ? z.GetString() : "الصالة الرئيسية")));
    return Results.Json(new { id });
});

// ---------- shifts ----------
api.MapGet("/shifts", () => Results.Json(Db.Query(@"SELECT s.*,
    (SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.shift_id=s.id AND p.method='cash') AS cash_sales,
    (SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.shift_id=s.id AND p.method='card') AS card_sales,
    (SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.shift_id=s.id AND p.method='wallet') AS wallet_sales,
    (SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.shift_id=s.id) AS total_sales,
    (SELECT COALESCE(SUM(amount),0) FROM cash_moves m WHERE m.shift_id=s.id AND m.kind='deposit') AS deposits,
    (SELECT COALESCE(SUM(amount),0) FROM cash_moves m WHERE m.shift_id=s.id AND m.kind='withdraw') AS withdrawals,
    (SELECT COALESCE(SUM(amount),0) FROM cash_moves m WHERE m.shift_id=s.id AND m.kind='expense') AS expenses,
    (SELECT COUNT(*) FROM orders o WHERE o.shift_id=s.id AND o.status IN ('paid','closed')) AS orders_count,
    (SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.shift_id=s.id AND p.amount<0
        AND (s.closed_at IS NULL OR p.created_at > s.closed_at)) AS adjustments
    FROM shifts s ORDER BY s.id DESC LIMIT 50")));

api.MapGet("/shifts/current", () => Results.Json(Shift() ?? (object)new { none = true }));

api.MapPost("/shifts/open", async (HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    double opening = b.TryGetProperty("opening_cash", out var o) ? o.GetDouble() : 0;
    if (Shift() is not null) return Results.Json(new { error = "فيه وردية مفتوحة بالفعل" }, statusCode: 400);
    long id = Db.Insert("INSERT INTO shifts(opened_at,opening_cash,status,opened_by) VALUES(@t,@c,'open','admin')",
        P(("@t", Now()), ("@c", opening)));
    Db.Insert("INSERT INTO cash_moves(shift_id,kind,amount,note,created_at) VALUES(@s,'opening',@a,'رصيد افتتاحي',@t)",
        P(("@s", id), ("@a", opening), ("@t", Now())));
    return Results.Json(new { id });
});

api.MapPost("/shifts/{id:long}/close", async (long id, HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    double counted = b.TryGetProperty("counted_cash", out var c) ? c.GetDouble() : 0;
    var s = Db.One("SELECT * FROM shifts WHERE id=@id", P(("@id", id)));
    if (s is null) return Results.NotFound();
    if (Convert.ToString(s["status"]) == "closed") return Results.Json(new { error = "الوردية مقفولة بالفعل" }, statusCode: 400);
    if (counted < 0) return Results.Json(new { error = "الكاش الفعلي لا يكون سالب" }, statusCode: 400);
    double expected = ExpectedCash(id);
    Db.Exec("UPDATE shifts SET status='closed', closed_at=@t, counted_cash=@c, expected_cash=@e WHERE id=@id",
        P(("@t", Now()), ("@c", counted), ("@e", expected), ("@id", id)));
    return Results.Json(new { ok = true, expected, counted, difference = counted - expected });
});

api.MapGet("/shifts/{id:long}/report", (long id) =>
{
    var s = Db.One("SELECT * FROM shifts WHERE id=@id", P(("@id", id)));
    if (s is null) return Results.NotFound();
    return Results.Json(new
    {
        shift = s,
        expected_cash = ExpectedCash(id),
        payments = Db.Query("SELECT method,COUNT(*) AS count,SUM(amount) AS amount FROM payments WHERE shift_id=@id GROUP BY method", P(("@id", id))),
        moves = Db.Query("SELECT * FROM cash_moves WHERE shift_id=@id ORDER BY id", P(("@id", id))),
        orders = Db.Query(@"SELECT o.id,o.number,o.type,o.status,o.total,o.payment_method,o.paid_at,t.name AS table_name
            FROM orders o LEFT JOIN tables t ON t.id=o.table_id
            WHERE o.shift_id=@id AND o.status IN ('paid','closed','refunded') ORDER BY o.id", P(("@id", id))),
        expenses = Db.Query("SELECT id,category,amount,note,created_at FROM expenses WHERE shift_id=@id ORDER BY id", P(("@id", id)))
    });
});

// ---------- cash ----------
api.MapGet("/cash", () =>
{
    var s = Shift();
    if (s is null) return Results.Json(new { none = true });
    long id = Convert.ToInt64(s["id"]);
    return Results.Json(new
    {
        shift = s,
        expected = ExpectedCash(id),
        cash_sales = Db.ScalarDouble("SELECT COALESCE(SUM(amount),0) FROM payments WHERE shift_id=@id AND method='cash'", P(("@id", id))),
        prior_refunds = Db.ScalarDouble(@"SELECT COALESCE(SUM(p.amount),0) FROM payments p JOIN shifts s2 ON s2.id=p.shift_id
            WHERE p.amount<0 AND s2.status='closed' AND substr(p.created_at,1,10)=substr(@now,1,10)", P(("@now", Now()))),
        card_sales = Db.ScalarDouble("SELECT COALESCE(SUM(amount),0) FROM payments WHERE shift_id=@id AND method='card'", P(("@id", id))),
        wallet_sales = Db.ScalarDouble("SELECT COALESCE(SUM(amount),0) FROM payments WHERE shift_id=@id AND method='wallet'", P(("@id", id))),
        moves = Db.Query("SELECT * FROM cash_moves WHERE shift_id=@id ORDER BY id DESC", P(("@id", id))),
        expenses = Db.Query("SELECT * FROM expenses ORDER BY id DESC LIMIT 40")
    });
});

api.MapDelete("/expenses/{id:long}", (long id) =>
{
    var e = Db.One("SELECT * FROM expenses WHERE id=@id", P(("@id", id)));
    if (e is null) return Results.NotFound();
    Db.Exec(@"DELETE FROM cash_moves WHERE shift_id IS @s AND kind='expense' AND ABS(amount-@a)<0.009 AND note IS @n",
        P(("@s", e["shift_id"]), ("@a", e["amount"]), ("@n", e["note"] ?? "")));
    Db.Exec("DELETE FROM expenses WHERE id=@id", P(("@id", id)));
    return Results.Json(new { ok = true });
});

api.MapPost("/cash/move", async (HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    var s = Shift();
    if (s is null) return Results.Json(new { error = "مفيش وردية مفتوحة" }, statusCode: 400);
    string kind = b.GetProperty("kind").GetString() ?? "deposit";
    double amount = b.GetProperty("amount").GetDouble();
    string note = b.TryGetProperty("note", out var n) ? n.GetString() ?? "" : "";
    if (amount <= 0) return Results.Json(new { error = "المبلغ لازم يكون أكبر من صفر" }, statusCode: 400);
    Db.Insert("INSERT INTO cash_moves(shift_id,kind,amount,note,created_at) VALUES(@s,@k,@a,@n,@t)",
        P(("@s", s["id"]), ("@k", kind), ("@a", amount), ("@n", note), ("@t", Now())));
    if (kind == "expense")
        Db.Insert("INSERT INTO expenses(category,amount,note,shift_id,created_at) VALUES('مصروفات تشغيل',@a,@n,@s,@t)",
            P(("@a", amount), ("@n", note), ("@s", s["id"]), ("@t", Now())));
    return Results.Json(new { ok = true });
});

// ---------- menu ----------
api.MapGet("/categories", () => Results.Json(Db.Query("SELECT * FROM categories ORDER BY sort,id")));
api.MapPost("/categories", async (HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    string kname = (b.TryGetProperty("name", out var kn) ? kn.GetString() ?? "" : "").Trim();
    if (kname.Length == 0) return Results.Json(new { error = "اسم القسم مطلوب" }, statusCode: 400);
    long id = Db.Insert("INSERT INTO categories(name,sort) VALUES(@n,(SELECT COALESCE(MAX(sort),0)+1 FROM categories))",
        P(("@n", b.GetProperty("name").GetString())));
    return Results.Json(new { id });
});

api.MapPost("/products", async (HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    string pname = (b.TryGetProperty("name", out var pn) ? pn.GetString() ?? "" : "").Trim();
    if (pname.Length == 0) return Results.Json(new { error = "اسم الصنف مطلوب" }, statusCode: 400);
    if (b.TryGetProperty("price", out var pp) && pp.GetDouble() < 0) return Results.Json(new { error = "السعر لا يكون سالب" }, statusCode: 400);
    long id = Db.Insert(@"INSERT INTO products(category_id,name,price,cost,available,prep_minutes,sold,sort)
        VALUES(@c,@n,@p,@co,1,@m,0,(SELECT COALESCE(MAX(sort),0)+1 FROM products))",
        P(("@c", b.GetProperty("category_id").GetInt64()), ("@n", b.GetProperty("name").GetString()),
          ("@p", b.GetProperty("price").GetDouble()), ("@co", b.TryGetProperty("cost", out var c) ? c.GetDouble() : 0),
          ("@m", b.TryGetProperty("prep_minutes", out var m) ? m.GetInt32() : 12)));
    return Results.Json(new { id });
});

api.MapPatch("/products/{id:long}", async (long id, HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    foreach (var prop in new[] { "name", "price", "cost", "available", "prep_minutes", "category_id" })
        if (b.TryGetProperty(prop, out var v))
        {
            object? val = v.ValueKind switch
            {
                JsonValueKind.String => v.GetString(),
                JsonValueKind.Number => v.GetDouble(),
                JsonValueKind.True => 1, JsonValueKind.False => 0, _ => null
            };
            if (val is not null) Db.Exec($"UPDATE products SET {prop}=@v WHERE id=@id", P(("@v", val), ("@id", id)));
        }
    return Results.Json(new { ok = true });
});

api.MapDelete("/products/{id:long}", (long id) =>
{
    Db.Exec("DELETE FROM products WHERE id=@id", P(("@id", id)));
    return Results.Json(new { ok = true });
});

// ---------- inventory ----------
api.MapGet("/inventory", () => Results.Json(new
{
    items = Db.Query("SELECT * FROM inventory ORDER BY name"),
    moves = Db.Query(@"SELECT m.*,i.name AS item_name FROM stock_moves m JOIN inventory i ON i.id=m.item_id ORDER BY m.id DESC LIMIT 40")
}));

api.MapPost("/inventory/{id:long}/move", async (long id, HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    double qty = b.GetProperty("qty").GetDouble();
    string kind = b.GetProperty("kind").GetString() ?? "in";
    string note = b.TryGetProperty("note", out var n) ? n.GetString() ?? "" : "";
    double delta = kind == "out" ? -Math.Abs(qty) : Math.Abs(qty);
    Db.Exec("UPDATE inventory SET qty=qty+@d WHERE id=@id", P(("@d", delta), ("@id", id)));
    Db.Insert("INSERT INTO stock_moves(item_id,kind,qty,note,created_at) VALUES(@i,@k,@q,@n,@t)",
        P(("@i", id), ("@k", kind), ("@q", Math.Abs(qty)), ("@n", note), ("@t", Now())));
    return Results.Json(new { ok = true });
});

api.MapPost("/inventory", async (HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    long id = Db.Insert("INSERT INTO inventory(name,unit,qty,min_qty,cost) VALUES(@n,@u,@q,@m,@c)",
        P(("@n", b.GetProperty("name").GetString()), ("@u", b.TryGetProperty("unit", out var u) ? u.GetString() : "كجم"),
          ("@q", b.TryGetProperty("qty", out var q) ? q.GetDouble() : 0), ("@m", b.TryGetProperty("min_qty", out var m) ? m.GetDouble() : 0),
          ("@c", b.TryGetProperty("cost", out var c) ? c.GetDouble() : 0)));
    return Results.Json(new { id });
});

// ---------- reports ----------
api.MapGet("/reports", (string? from, string? to) =>
{
    string f = string.IsNullOrEmpty(from) ? DateTime.Today.ToString("yyyy-MM-dd") : from;
    string t = string.IsNullOrEmpty(to) ? DateTime.Today.ToString("yyyy-MM-dd") : to;
    if (!DateTime.TryParse(f, out var fd) || !DateTime.TryParse(t, out var td))
        return Results.Json(new { error = "تاريخ غير صحيح" }, statusCode: 400);
    if (fd > td) return Results.Json(new { error = "تاريخ البداية بعد النهاية" }, statusCode: 400);
    if (td > DateTime.Today) td = DateTime.Today;
    f = fd.ToString("yyyy-MM-dd"); t = td.ToString("yyyy-MM-dd");
    var args = P(("@f", f + " 00:00:00"), ("@t", t + " 23:59:59"));
    var totals = Db.One(@"SELECT COUNT(*) AS orders, COALESCE(SUM(total - COALESCE(refunded,0)),0) AS sales, COALESCE(SUM(discount),0) AS discount,
        COALESCE(SUM(service),0) AS service, COALESCE(SUM(tax),0) AS tax FROM orders
        WHERE status IN ('paid','closed','refunded') AND paid_at BETWEEN @f AND @t", args);
    return Results.Json(new
    {
        from = f, to = t, totals,
        by_method = Db.Query(@"SELECT payment_method AS method, COUNT(*) AS count, SUM(total - COALESCE(refunded,0)) AS amount FROM orders
            WHERE status IN ('paid','closed','refunded') AND paid_at BETWEEN @f AND @t GROUP BY payment_method", args),
        by_type = Db.Query(@"SELECT type, COUNT(*) AS count, SUM(total - COALESCE(refunded,0)) AS amount FROM orders
            WHERE status IN ('paid','closed','refunded') AND paid_at BETWEEN @f AND @t GROUP BY type", args),
        by_hour = Db.Query(@"SELECT substr(paid_at,12,2) AS hour, COUNT(*) AS count, SUM(total - COALESCE(refunded,0)) AS amount FROM orders
            WHERE status IN ('paid','closed','refunded') AND paid_at BETWEEN @f AND @t GROUP BY hour ORDER BY hour", args),
        top_products = Db.Query(@"SELECT i.name, SUM(i.qty) AS qty, SUM(i.qty*i.unit_price) AS revenue
            FROM order_items i JOIN orders o ON o.id=i.order_id
            WHERE o.status IN ('paid','closed','refunded') AND o.paid_at BETWEEN @f AND @t
            GROUP BY i.name ORDER BY revenue DESC LIMIT 8", args),
        daily = Db.Query(@"SELECT substr(paid_at,1,10) AS day, COUNT(*) AS count, SUM(total - COALESCE(refunded,0)) AS amount FROM orders
            WHERE status IN ('paid','closed','refunded') AND paid_at BETWEEN @f AND @t GROUP BY day ORDER BY day", args),
        expenses = Db.ScalarDouble("SELECT COALESCE(SUM(amount),0) FROM expenses WHERE created_at BETWEEN @f AND @t", args),
        avg_ticket = Db.ScalarDouble(@"SELECT COALESCE(SUM(total - COALESCE(refunded,0)),0)/NULLIF(COUNT(*),0) FROM orders WHERE status IN ('paid','closed','refunded') AND paid_at BETWEEN @f AND @t", args)
    });
});

api.MapGet("/dashboard", () =>
{
    string today = DateTime.Today.ToString("yyyy-MM-dd");
    var args = P(("@f", today + " 00:00:00"), ("@t", today + " 23:59:59"));
    return Results.Json(new
    {
        today_sales = Db.ScalarDouble("SELECT COALESCE(SUM(total - COALESCE(refunded,0)),0) FROM orders WHERE status IN ('paid','closed','refunded') AND paid_at BETWEEN @f AND @t", args),
        today_orders = Db.Scalar("SELECT COUNT(*) FROM orders WHERE status IN ('paid','closed','refunded') AND paid_at BETWEEN @f AND @t", args),
        avg_ticket = Db.ScalarDouble("SELECT COALESCE(SUM(total - COALESCE(refunded,0)),0)/NULLIF(COUNT(*),0) FROM orders WHERE status IN ('paid','closed','refunded') AND paid_at BETWEEN @f AND @t", args),
        open_orders = Db.Scalar("SELECT COUNT(*) FROM orders WHERE status IN ('open','sent','ready','served')"),
        kitchen_queue = Db.Scalar("SELECT COUNT(*) FROM order_items WHERE status IN ('new','preparing')"),
        tables_busy = Db.Scalar("SELECT COUNT(*) FROM tables WHERE status='occupied'"),
        tables_total = Db.Scalar("SELECT COUNT(*) FROM tables"),
        low_stock = Db.Query("SELECT name,qty,min_qty,unit FROM inventory WHERE qty <= min_qty ORDER BY qty LIMIT 5"),
        top_products = Db.Query(@"SELECT i.name, SUM(i.qty) AS qty FROM order_items i JOIN orders o ON o.id=i.order_id
            WHERE o.paid_at BETWEEN @f AND @t GROUP BY i.name ORDER BY qty DESC LIMIT 5", args),
        hourly = Db.Query(@"SELECT substr(paid_at,12,2) AS hour, SUM(total) AS amount FROM orders
            WHERE status IN ('paid','closed','refunded') AND paid_at BETWEEN @f AND @t GROUP BY hour ORDER BY hour", args),
        recent = Db.Query(@"SELECT o.id,o.number,o.type,o.status,o.total,t.name AS table_name,o.created_at FROM orders o
            LEFT JOIN tables t ON t.id=o.table_id ORDER BY o.id DESC LIMIT 6"),
        shift = Shift(),
        expected_cash = Shift() is null ? 0 : ExpectedCash(Convert.ToInt64(Shift()!["id"]))
    });
});

// ---------- employees ----------
api.MapGet("/employees", () => Results.Json(Db.Query("SELECT * FROM employees ORDER BY id")));

api.MapPost("/employees", async (HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    string ename = (b.TryGetProperty("name", out var en) ? en.GetString() ?? "" : "").Trim();
    if (ename.Length == 0) return Results.Json(new { error = "اسم الموظف مطلوب" }, statusCode: 400);
    long id = Db.Insert("INSERT INTO employees(name,role,phone,active,salary,shift_name) VALUES(@n,@r,@p,1,@s,@sh)",
        P(("@n", b.GetProperty("name").GetString()), ("@r", b.TryGetProperty("role", out var r) ? r.GetString() : "كاشير"),
          ("@p", b.TryGetProperty("phone", out var p) ? p.GetString() : ""),
          ("@s", b.TryGetProperty("salary", out var s) ? s.GetDouble() : 0),
          ("@sh", b.TryGetProperty("shift_name", out var sn) ? sn.GetString() : "صباحي")));
    return Results.Json(new { id });
});

api.MapPatch("/employees/{id:long}", async (long id, HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    if (b.TryGetProperty("active", out var a)) Db.Exec("UPDATE employees SET active=@v WHERE id=@id", P(("@v", a.ValueKind == JsonValueKind.True ? 1 : 0), ("@id", id)));
    if (b.TryGetProperty("role", out var r)) Db.Exec("UPDATE employees SET role=@v WHERE id=@id", P(("@v", r.GetString()), ("@id", id)));
    return Results.Json(new { ok = true });
});

// ---------- customers ----------
api.MapGet("/customers", () => Results.Json(Db.Query(@"SELECT c.*,
    (SELECT COUNT(*) FROM orders o WHERE o.customer_id=c.id) AS orders_count FROM customers c ORDER BY c.total_spent DESC")));

api.MapPost("/customers", async (HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    string cname = (b.TryGetProperty("name", out var cn) ? cn.GetString() ?? "" : "").Trim();
    if (cname.Length == 0) return Results.Json(new { error = "اسم العميل مطلوب" }, statusCode: 400);
    long id = Db.Insert("INSERT INTO customers(name,phone,points,visits,total_spent,tier) VALUES(@n,@p,0,0,0,'منتظم')",
        P(("@n", b.GetProperty("name").GetString()), ("@p", b.TryGetProperty("phone", out var p) ? p.GetString() : "")));
    return Results.Json(new { id });
});

// ---------- delivery ----------
api.MapGet("/deliveries", () => Results.Json(Db.Query(@"SELECT o.id,o.number,o.status,o.total,o.created_at,o.paid_at,
    o.delivery_address,o.delivery_zone,o.delivery_fee,o.driver_id,e.name AS driver_name,c.name AS customer_name
    FROM orders o LEFT JOIN employees e ON e.id=o.driver_id LEFT JOIN customers c ON c.id=o.customer_id
    WHERE o.type='delivery' ORDER BY o.id DESC LIMIT 40")));

api.MapPost("/deliveries/{id:long}", async (long id, HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    var ord = Db.One("SELECT status FROM orders WHERE id=@id", P(("@id", id)));
    if (ord is null) return Results.NotFound();
    string ost = Convert.ToString(ord["status"]) ?? "";
    if (ost is "closed" or "cancelled" or "refunded") return Results.Json(new { error = "الطلب مقفول، مينفعش يتعيّن عليه دليفري" }, statusCode: 400);
    if (b.TryGetProperty("driver_id", out var d))
        Db.Exec("UPDATE orders SET driver_id=@d WHERE id=@id", P(("@d", d.ValueKind == JsonValueKind.Null ? null : d.GetInt64()), ("@id", id)));
    if (b.TryGetProperty("status", out var s))
        Db.Exec("UPDATE orders SET delivery_status=@s WHERE id=@id", P(("@s", s.GetString()), ("@id", id)));
    return Results.Json(new { ok = true });
});

// ---------- settings ----------
api.MapGet("/settings", () => Results.Json(Db.Query("SELECT key,value FROM settings WHERE key NOT LIKE 'admin_%'")));
api.MapPost("/settings", async (HttpContext ctx) =>
{
    var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
    foreach (var prop in b.EnumerateObject())
        Db.Exec("INSERT INTO settings(key,value) VALUES(@k,@v) ON CONFLICT(key) DO UPDATE SET value=@v",
            P(("@k", prop.Name), ("@v", prop.Value.ToString())));
    return Results.Json(new { ok = true });
});

// ---------- demo mode ----------
// إعادة الديمو لحالة البيانات التجريبية النضيفة. POST + confirm عشان مايتشغلش بالغلط
// من زائر أو من crawler، وبيرجّع عدّادات عشان اللي بينده يتأكد إن الريسِت اتنفذ.
api.MapPost("/demo/reset", async (HttpContext ctx) =>
{
    string confirm = "";
    try
    {
        var b = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Request.Body);
        if (b.ValueKind == JsonValueKind.Object && b.TryGetProperty("confirm", out var c)) confirm = c.GetString() ?? "";
    }
    catch { }
    if (confirm != "reset-demo")
        return Results.Json(new { error = "محتاج تأكيد: {\"confirm\":\"reset-demo\"}" }, statusCode: 400);
    Db.Reset(dbPath);
    return Results.Json(new
    {
        ok = true,
        at = Now(),
        products = Db.Scalar("SELECT COUNT(*) FROM products"),
        tables = Db.Scalar("SELECT COUNT(*) FROM tables"),
        orders = Db.Scalar("SELECT COUNT(*) FROM orders"),
        customers = Db.Scalar("SELECT COUNT(*) FROM customers")
    });
});

api.MapPost("/demo/seed-today", () =>
{
    // fills earlier hours of today with realistic paid orders so charts and reports have shape
    var rnd = new Random();
    var products = Db.Query("SELECT id,name,price,cost FROM products");
    var tables = Db.Query("SELECT id FROM tables");
    var methods = new[] { "cash", "cash", "cash", "card", "card", "wallet" };
    var types = new[] { "dinein", "dinein", "dinein", "takeaway", "delivery" };
    int made = 0;
    for (int hour = 10; hour < DateTime.Now.Hour; hour++)
    {
        int count = rnd.Next(2, 5);
        for (int k = 0; k < count; k++)
        {
            var at = DateTime.Today.AddHours(hour).AddMinutes(rnd.Next(0, 58));
            if (at > DateTime.Now) continue;
            string type = types[rnd.Next(types.Length)];
            object? tableId = type == "dinein" ? tables[rnd.Next(tables.Count)]["id"] : null;
            double subtotal = 0;
            var lines = new List<(long id, string name, int qty, double price, double cost)>();
            int n = rnd.Next(1, 4);
            for (int l = 0; l < n; l++)
            {
                var pr = products[rnd.Next(products.Count)];
                int qty = rnd.Next(1, 3);
                double price = Convert.ToDouble(pr["price"]);
                subtotal += qty * price;
                lines.Add((Convert.ToInt64(pr["id"]), pr["name"]!.ToString()!, qty, price, Convert.ToDouble(pr["cost"])));
            }
            double service = Math.Round(subtotal * Num("service_rate") / 100.0, 2);
            double tax = Math.Round((subtotal + service) * Num("tax_rate") / 100.0, 2);
            double total = Math.Round(subtotal + service + tax, 2);
            string stamp = at.ToString("yyyy-MM-dd HH:mm:ss");
            long number = 1001 + Db.Scalar("SELECT COUNT(*) FROM orders");
            long id = Db.Insert(@"INSERT INTO orders(number,type,status,table_id,customer_id,created_at,sent_at,paid_at,closed_at,subtotal,discount,service,tax,total,payment_method,notes)
                VALUES(@n,@t,'closed',@tb,NULL,@at,@at,@at,@at,@sub,0,@sv,@tx,@tot,@m,'')",
                P(("@n", number), ("@t", type), ("@tb", tableId), ("@at", stamp), ("@sub", subtotal), ("@sv", service),
                  ("@tx", tax), ("@tot", total), ("@m", methods[rnd.Next(methods.Length)])));
            foreach (var it in lines)
                Db.Insert("INSERT INTO order_items(order_id,product_id,name,qty,unit_price,cost,notes,status) VALUES(@o,@p,@n,@q,@u,@c,'','served')",
                    P(("@o", id), ("@p", it.id), ("@n", it.name), ("@q", it.qty), ("@u", it.price), ("@c", it.cost)));
            made++;
        }
    }
    return Results.Json(new { ok = true, created = made });
});

api.MapGet("/health", () => Results.Json(new { ok = true, db = File.Exists(dbPath), at = Now() }));

app.MapFallbackToFile("index.html");
app.Run();

// ---------- helpers ----------
List<SqliteParameter> P(params (string, object?)[] items)
{
    var list = new List<SqliteParameter>();
    foreach (var (k, v) in items) list.Add(new SqliteParameter(k, v ?? DBNull.Value));
    return list;
}

static string Now() => DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");

double Num(string key)
{
    var v = Db.One("SELECT value FROM settings WHERE key=@k", P(("@k", key)))?["value"];
    return v is null ? 0 : double.Parse(v.ToString()!);
}

Dictionary<string, object?>? Shift() =>
    Db.One("SELECT * FROM shifts WHERE status='open' ORDER BY id DESC LIMIT 1");

double ExpectedCash(long shiftId)
{
    double opening = Db.ScalarDouble("SELECT COALESCE(SUM(amount),0) FROM cash_moves WHERE shift_id=@s AND kind='opening'", P(("@s", shiftId)));
    double cash = Db.ScalarDouble("SELECT COALESCE(SUM(amount),0) FROM payments WHERE shift_id=@s AND method='cash'", P(("@s", shiftId)));
    double dep = Db.ScalarDouble("SELECT COALESCE(SUM(amount),0) FROM cash_moves WHERE shift_id=@s AND kind='deposit'", P(("@s", shiftId)));
    double wd = Db.ScalarDouble("SELECT COALESCE(SUM(amount),0) FROM cash_moves WHERE shift_id=@s AND kind IN ('withdraw','expense')", P(("@s", shiftId)));
    return Math.Round(opening + cash + dep - wd, 2);
}

string? StockShortage(long productId, int qty)
{
    var rows = Db.Query(@"SELECT i.name, i.unit, i.qty AS available, ps.qty_per_unit
        FROM product_stock ps JOIN inventory i ON i.id=ps.item_id
        WHERE ps.product_id=@p AND ps.qty_per_unit > 0", P(("@p", productId)));
    foreach (var r in rows)
    {
        double need = Convert.ToDouble(r["qty_per_unit"]) * qty;
        double have = Convert.ToDouble(r["available"]);
        if (need > have + 0.0001)
            return $"المخزون مش كافي: {r["name"]} متاح {Math.Round(have, 2)} {r["unit"]} ومطلوب {Math.Round(need, 2)}";
    }
    return null;
}

void DeductStock(long orderId, long number)
{
    var lines = Db.Query(@"SELECT i.id AS item_id, SUM(ps.qty_per_unit * oi.qty) AS used
        FROM order_items oi JOIN product_stock ps ON ps.product_id=oi.product_id JOIN inventory i ON i.id=ps.item_id
        WHERE oi.order_id=@o AND ps.qty_per_unit > 0 GROUP BY i.id", P(("@o", orderId)));
    foreach (var l in lines)
    {
        double used = Convert.ToDouble(l["used"]);
        if (used <= 0) continue;
        Db.Exec("UPDATE inventory SET qty = qty - @u WHERE id=@id", P(("@u", used), ("@id", l["item_id"])));
        Db.Insert("INSERT INTO stock_moves(item_id,kind,qty,note,created_at) VALUES(@i,'out',@q,'بيع طلب #'||@n,@t)",
            P(("@i", l["item_id"]), ("@q", Math.Round(used, 3)), ("@n", number), ("@t", Now())));
    }
}

void RestoreStock(long orderId, long number)
{
    var lines = Db.Query(@"SELECT i.id AS item_id, SUM(ps.qty_per_unit * oi.qty) AS used
        FROM order_items oi JOIN product_stock ps ON ps.product_id=oi.product_id JOIN inventory i ON i.id=ps.item_id
        WHERE oi.order_id=@o AND ps.qty_per_unit > 0 GROUP BY i.id", P(("@o", orderId)));
    foreach (var l in lines)
    {
        double used = Convert.ToDouble(l["used"]);
        if (used <= 0) continue;
        Db.Exec("UPDATE inventory SET qty = qty + @u WHERE id=@id", P(("@u", used), ("@id", l["item_id"])));
        Db.Insert("INSERT INTO stock_moves(item_id,kind,qty,note,created_at) VALUES(@i,'in',@q,'استرجاع طلب #'||@n,@t)",
            P(("@i", l["item_id"]), ("@q", Math.Round(used, 3)), ("@n", number), ("@t", Now())));
    }
}

IResult? OrderGate(long orderId)
{
    var o = Db.One("SELECT status FROM orders WHERE id=@id", P(("@id", orderId)));
    if (o is null) return Results.NotFound();
    string st = Convert.ToString(o["status"]) ?? "";
    if (st != "open" && st != "sent") return Results.Json(new { error = "الطلب مقفول، مينفعش يتعدل" }, statusCode: 400);
    return null;
}

void Recalc(long orderId)
{
    var o = Db.One("SELECT * FROM orders WHERE id=@id", P(("@id", orderId)));
    if (o is null) return;
    double subtotal = Db.ScalarDouble("SELECT COALESCE(SUM(qty*unit_price - COALESCE(discount,0)),0) FROM order_items WHERE order_id=@id", P(("@id", orderId)));
    if (subtotal < 0) subtotal = 0;
    double discount = Convert.ToDouble(o["discount"]);
    double serviceRate = Num("service_rate") / 100.0;
    double taxRate = Num("tax_rate") / 100.0;
    double net = Math.Max(0, subtotal - discount);
    double service = Math.Round(net * serviceRate, 2);
    double tax = Math.Round((net + service) * taxRate, 2);
    double total = Math.Round(net + service + tax, 0, MidpointRounding.AwayFromZero);
    Db.Exec("UPDATE orders SET subtotal=@s,service=@sv,tax=@tx,total=@t WHERE id=@id",
        P(("@s", subtotal), ("@sv", service), ("@tx", tax), ("@t", total), ("@id", orderId)));
}

static class Password
{
    public static string Hash(string password, string salt)
    {
        var bytes = Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(password), Convert.FromBase64String(salt), 100000, HashAlgorithmName.SHA256, 32);
        return Convert.ToBase64String(bytes);
    }
    public static bool Verify(string password, string salt, string hash)
    {
        try { return CryptographicOperations.FixedTimeEquals(Convert.FromBase64String(Hash(password, salt)), Convert.FromBase64String(hash)); }
        catch { return false; }
    }
}
