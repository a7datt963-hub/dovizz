const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');
const axios = require('axios');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);

// دالة لجلب توقيت سوريا الحالي
function getSyriaTime() {
    return new Date(new Date().toLocaleString("en-US", {timeZone: "Asia/Damascus"}));
}

// دالة جلب السعر التلقائي (المعدلة لتناسب الرابط الجديد)
async function fetchAutoRate() {
    try {
        const resp = await axios.get("https://sse.sp-today.com/snapshot", {
            headers: { 'User-Agent': 'Mozilla/5.0' }
        });
        // الوصول للبيانات: data -> currencies -> USD:damascus
        const usdData = resp.data.data.currencies['USD:damascus'];
        return { 
            buy: usdData.buy, 
            sell: usdData.sell 
        };
    } catch (e) {
        console.error("خطأ في جلب السعر من المصدر:", e.message);
        return null;
    }
}

// جلب البيانات الأساسية (المعدلة للتحديث التلقائي)
app.get('/api/data', async (req, res) => {
    try {
        const { data: settings, error: settingsError } = await supabase.from('settings').select('*').single();
        const { data: notifications } = await supabase.from('notifications').select('*').order('created_at', { ascending: false });

        if (settingsError) throw settingsError;

        let finalData = { ...settings };
        const now = getSyriaTime();
        const hour = now.getHours();

        // تحديث حالة السوق تلقائياً حسب الوقت
        if (settings.market_mode === 'auto') {
            if (hour >= 10 && hour < 11) finalData.market_status = 'opening';
            else if (hour >= 11 && hour < 20) finalData.market_status = 'open';
            else finalData.market_status = 'closed';
        }

        // تحديث السعر تلقائياً إذا كان الوضع auto
        if (settings.rate_mode === 'auto') {
            const autoPrice = await fetchAutoRate();
            if (autoPrice) {
                finalData.buy_price = autoPrice.buy;
                finalData.sell_price = autoPrice.sell;

                // حفظ السعر الجديد والحالة في قاعدة البيانات فوراً
                await supabase.from('settings').update({
                    buy_price: autoPrice.buy,
                    sell_price: autoPrice.sell,
                    market_status: finalData.market_status
                }).eq('id', 1);
            }
        }

        res.json({ settings: finalData, notifications });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// تحديث الإعدادات يدوياً من لوحة التحكم
app.post('/api/update', async (req, res) => {
    const { password, updates } = req.body;
    const { data: settings } = await supabase.from('settings').select('admin_password').single();

    if (password !== settings.admin_password) return res.status(401).json({ error: "كلمة السر خطأ" });

    await supabase.from('settings').update(updates).eq('id', 1);
    res.json({ success: true });
});

// إرسال إشعار
app.post('/api/notify', async (req, res) => {
    const { password, content } = req.body;
    const { data: settings } = await supabase.from('settings').select('admin_password').single();
    if (password !== settings.admin_password) return res.status(401).json({ error: "خطأ" });

    await supabase.from('notifications').insert([{ content }]);
    res.json({ success: true });
});

// تغيير كلمة السر
app.post('/api/change-pass', async (req, res) => {
    const { securityCode, newPassword } = req.body;
    if (securityCode !== "1984") return res.status(403).json({ error: "رمز الأمان خطأ" });

    await supabase.from('settings').update({ admin_password: newPassword }).eq('id', 1);
    res.json({ success: true });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
