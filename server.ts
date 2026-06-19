import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import Parser from "rss-parser";
import crypto from "crypto";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3000;
const DATA_DIR = path.join(process.cwd(), "data");
const ARTICLES_FILE = path.join(DATA_DIR, "news_aggregator.json");

// Ensure data directory and file exist
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(ARTICLES_FILE)) {
  fs.writeFileSync(ARTICLES_FILE, JSON.stringify([], null, 2), "utf8");
}

app.use(express.json());

// Set up CORS manually since this app may run behind proxies
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  next();
});

// Configure Gemini client
let ai: GoogleGenAI | null = null;
if (process.env.GEMINI_API_KEY) {
  ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      }
    }
  });
} else {
  console.warn("⚠️ Warning: GEMINI_API_KEY is missing in your environment. AI enhancements will be simulated.");
}

// RSS feeds list
const RSS_FEEDS: Record<string, string[]> = {
  science: ["https://www.sciencedaily.com/rss/top/science.xml"],
  morocco_ocp: [
    "https://www.hespress.com/feed/",
    "https://www.mapnews.ma/ar/rss.xml"
  ],
  tech: ["https://wamda.com/ar/feed"]
};

// Keyword validations for classification
const KEYWORD_VALIDATION = {
  morocco_ocp: ["المغرب", "OCP", "المكتب الشريف", "الفوسفاط", "فوسفاط", "الرباط", "الدار البيضاء", "مغربي", "مغربية"],
  science: ["علم", "اكتشاف", "بحث", "فضاء", "طاقة", "طب", "تكنولوجيا", "علوم", "مستقبل", "إنجاز"],
  tech: ["تكنولوجيا", "تقنية", "برمجيات", "رقمنة", "تطبيق", "هاتف", "إنترنت", "حاسوب", "روبوت", "اصطناعي"]
};

// Types
interface Article {
  id: string;
  title: string;
  summary: string;
  image_url: string | null;
  source_url: string;
  category: string;
  published_at: string;
  is_favorite: boolean;
  ai_titleAr?: string | null;
  ai_summaryAr?: string | null;
  ai_tags?: string[];
  ai_enhanced?: boolean;
}

// RSS Parser instance
const rssParser = new Parser({
  headers: {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
  },
  timeout: 6000,
  customFields: {
    item: [
      ["media:content", "mediaContent"],
      ["enclosure", "enclosure"],
    ]
  }
});

// Helper: load articles from file
function loadArticles(): Article[] {
  try {
    if (fs.existsSync(ARTICLES_FILE)) {
      const data = fs.readFileSync(ARTICLES_FILE, "utf8");
      return JSON.parse(data);
    }
  } catch (error) {
    console.error("Error loading articles:", error);
  }
  return [];
}

// Helper: save articles to file
function saveArticles(articles: Article[]) {
  try {
    fs.writeFileSync(ARTICLES_FILE, JSON.stringify(articles, null, 2), "utf8");
  } catch (error) {
    console.error("Error saving articles:", error);
  }
}

// Helper: Extract valid image URL from RSS item
function extractImageUrl(item: any): string | null {
  if (item.enclosure && item.enclosure.url) {
    return item.enclosure.url;
  }
  if (item.enclosure && typeof item.enclosure === "object" && item.enclosure.$?.url) {
    return item.enclosure.$?.url;
  }
  
  // Extract from custom field mediaContent
  if (item.mediaContent) {
    if (Array.isArray(item.mediaContent) && item.mediaContent[0]?.$?.url) {
      return item.mediaContent[0].$.url;
    } else if (item.mediaContent.$?.url) {
      return item.mediaContent.$.url;
    }
  }
  
  // Double check itemRaw fields
  const rawMediaContent = item["media:content"];
  if (rawMediaContent) {
    if (Array.isArray(rawMediaContent) && rawMediaContent[0]?.$?.url) {
      return rawMediaContent[0].$.url;
    } else if (rawMediaContent.$?.url) {
      return rawMediaContent.$.url;
    }
  }

  // Fallback: search <img> tag in content / summary
  const searchText = (item.content || item.summary || item.contentSnippet || "");
  const match = searchText.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (match && match[1]) {
    return match[1];
  }

  return null;
}

// Clean HTML tags from strings
function cleanHtml(text: string): string {
  if (!text) return "";
  return text.replace(/<\/?[^>]+(>|$)/g, "").trim();
}

// Helper: Detect if string contains English characters (more than 2 english letters)
function isEnglish(text: string): boolean {
  if (!text) return false;
  const englishChars = text.match(/[a-zA-Z]/g);
  return englishChars ? englishChars.length >= 3 : false;
}

// Helper: Translate text to Arabic using the free Translate custom API endpoint (gtx client)
async function translateToArabic(text: string): Promise<string> {
  if (!text || !isEnglish(text)) return text;
  
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ar&dt=t&q=${encodeURIComponent(text)}`;
  try {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!res.ok) throw new Error(`Status: ${res.status}`);
    const json = await res.json();
    if (json && json[0]) {
      const translatedParts = json[0]
        .filter((part: any) => part && typeof part[0] === "string")
        .map((part: any) => part[0]);
      return translatedParts.join("").trim();
    }
  } catch (err) {
    console.error("Translation helper failed, using original:", err);
  }
  return text;
}

// Smart classification & enrichment using Gemini
async function enrichWithGemini(title: string, summary: string, originalCategory: string): Promise<{
  titleAr: string;
  summaryAr: string;
  tags: string[];
}> {
  if (!ai) {
    console.log("Gemini API key is unconfigured. Translating content using high-availability Translate api.");
    const titleAr = await translateToArabic(title);
    const summaryAr = await translateToArabic(summary || "");
    return {
      titleAr,
      summaryAr,
      tags: [originalCategory === "science" ? "علوم" : originalCategory === "tech" ? "تكنولوجيا" : "المغرب"]
    };
  }

  try {
    const prompt = `أنت خبير إعلامي ومترجم أخبار ذكي ومحترف. 
قم بتحليل المقال التالي المصنف تحت فئة "${originalCategory === "science" ? "العلوم والبحث العلمي" : originalCategory === "tech" ? "التكنولوجيا والرقمنة" : "المغرب ومجموعة OCP"}".

العنوان الأصلي: ${title}
الملخص الأصلي: ${summary}

المطلوب بدقة:
1. صياغة أو ترجمة العنوان إلى لغة عربية فصحى جذابة وبليغة واحترافية خالية تماماً من الركاكة والترجمة الحرفية.
2. تلخيص المقال ومضمونه في حدود سطرين إلى ثلاثة أسطر بأسلوب عربي فصيح وشيق يلائم الصحافة الرقمية الراقية.
3. استخراج 3 إلى 5 وسوم (Tags) كلمات مفتاحية ذكية ومعبرة باللغة العربية عن الموضوع.

قم بتقديم النتيجة ككائن JSON ملتزماً بالبنية المذكورة في المخطط (Schema) بدقة متناهية ودون إي إضافات أو نصوص توضيحية.`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            titleAr: {
              type: Type.STRING,
              description: "العنوان المصاغ بالعربية الفصحى الإخبارية بطريقة ممتازة"
            },
            summaryAr: {
              type: Type.STRING,
              description: "ملخص مقتضب باللغة العربية الفصحى يوضح جوهر المقال"
            },
            tags: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: "وسوم وعلامات دلالية مثل مريخ، فوسفاط، رقمنة، شركة ناشئة"
            }
          },
          required: ["titleAr", "summaryAr", "tags"]
        }
      }
    });

    const resultText = response.text?.trim() || "";
    const parsed = JSON.parse(resultText);
    return {
      titleAr: parsed.titleAr || title,
      summaryAr: parsed.summaryAr || summary,
      tags: parsed.tags || []
    };
  } catch (error) {
    console.info("Gemini quota reached or API limited. Falling back to Translate API to translate to Arabic.");
    try {
      const titleAr = await translateToArabic(title);
      const summaryAr = await translateToArabic(summary || "");
      return {
        titleAr,
        summaryAr,
        tags: [originalCategory === "science" ? "علوم" : originalCategory === "tech" ? "تكنولوجيا" : "المغرب"]
      };
    } catch (fallbackError) {
      console.warn("Translate API fallback failed as well, using original text:", fallbackError);
      return {
        titleAr: title,
        summaryAr: cleanHtml(summary || ""),
        tags: [originalCategory === "science" ? "علوم" : originalCategory === "tech" ? "تكنولوجيا" : "المغرب"]
      };
    }
  }
}

// API: Get cached articles
app.get("/api/articles", async (req, res) => {
  const { category = "all", limit = "20", search = "" } = req.query;
  const articles = loadArticles();

  // Filter by category
  let filtered = articles;
  if (category !== "all") {
    filtered = filtered.filter(a => a.category === category);
  }

  // Filter by search query
  if (search) {
    const q = String(search).toLowerCase();
    filtered = filtered.filter(a => 
      a.title.toLowerCase().includes(q) || 
      (a.summary && a.summary.toLowerCase().includes(q)) ||
      (a.ai_titleAr && a.ai_titleAr.toLowerCase().includes(q)) ||
      (a.ai_summaryAr && a.ai_summaryAr.toLowerCase().includes(q)) ||
      (a.ai_tags && a.ai_tags.some(t => t.toLowerCase().includes(q)))
    );
  }

  // Sort by published date descending
  filtered.sort((a, b) => new Date(b.published_at).getTime() - new Date(a.published_at).getTime());

  // Apply limit
  const limitNum = parseInt(String(limit), 10) || 20;
  const sliceToReturn = filtered.slice(0, limitNum);

  // Return the results instantly to the user
  res.json(sliceToReturn);

  // Run any necessary translations in the background without blocking the HTTP response
  setTimeout(async () => {
    let modified = false;
    const freshArticles = loadArticles();

    for (const article of sliceToReturn) {
      let updated = false;

      // Find the article in fresh state to avoid overwrite conflicts
      const dbArticle = freshArticles.find(a => a.id === article.id);
      if (!dbArticle) continue;

      if (!dbArticle.ai_titleAr || isEnglish(dbArticle.ai_titleAr)) {
        dbArticle.ai_titleAr = await translateToArabic(dbArticle.title);
        updated = true;
      }

      if (!dbArticle.ai_summaryAr || isEnglish(dbArticle.ai_summaryAr)) {
        dbArticle.ai_summaryAr = await translateToArabic(dbArticle.summary || "");
        updated = true;
      }

      if (!dbArticle.ai_tags || dbArticle.ai_tags.length === 0) {
        dbArticle.ai_tags = [
          dbArticle.category === "science" ? "علوم" : 
          dbArticle.category === "tech" ? "تكنولوجيا" : "المغرب"
        ];
        updated = true;
      }

      if (updated) {
        modified = true;
      }
    }

    if (modified) {
      saveArticles(freshArticles);
    }
  }, 50);
});

// API: Toggle Favorite Status
app.post("/api/articles/:id/favorite", (req, res) => {
  const id = req.params.id;
  const articles = loadArticles();
  const index = articles.findIndex(a => a.id === id);

  if (index === -1) {
    return res.status(404).json({ error: "المقال غير موجود" });
  }

  articles[index].is_favorite = !articles[index].is_favorite;
  saveArticles(articles);
  res.json({ success: true, is_favorite: articles[index].is_favorite, article: articles[index] });
});

// Helper: Delay to mitigate rate limits
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// API: On-demand article translation and enrichment via Gemini
app.post("/api/articles/:id/enrich", async (req, res) => {
  const id = req.params.id;
  const articles = loadArticles();
  const index = articles.findIndex(a => a.id === id);

  if (index === -1) {
    return res.status(404).json({ error: "المقال غير موجود" });
  }

  const article = articles[index];
  console.log(`Manual request to enrich article via Gemini: "${article.title}"`);

  try {
    const enrichment = await enrichWithGemini(article.title, article.summary, article.category);
    
    article.ai_titleAr = enrichment.titleAr;
    article.ai_summaryAr = enrichment.summaryAr;
    article.ai_tags = enrichment.tags;
    article.ai_enhanced = true;

    saveArticles(articles);
    res.json({ success: true, article });
  } catch (err: any) {
    console.error("On-demand enrichment failed:", err);
    res.status(500).json({ error: "فشل تفعيل الذكاء الاصطناعي للمقال. قد تكون حصة الاستخدام اليومية منتهية." });
  }
});

// API: Manual Refresh of a Category
app.post("/api/refresh/:category", async (req, res) => {
  const category = req.params.category;
  const feeds = RSS_FEEDS[category];

  if (!feeds) {
    return res.status(400).json({ status: "error", detail: "الفئة المدخلة غير صحيحة" });
  }

  const currentArticles = loadArticles();
  const addedArticles: Article[] = [];
  let geminiCalls = 0;
  const GEMINI_CAP_PER_REFRESH = 3; // Max articles to auto-enrich with Gemini per refresh to protect daily/minute quota

  try {
    for (const feedUrl of feeds) {
      try {
        console.log(`Scraping RSS feed: ${feedUrl}`);
        const feed = await rssParser.parseURL(feedUrl);
        
        // Look at top 10 articles to select latest ones
        const entries = feed.items.slice(0, 10);

        for (const entry of entries) {
          if (!entry.link) continue;

          // Ensure we don't insert duplicate articles (keyed by md5 of source_url / link)
          const id = crypto.createHash("md5").update(entry.link).digest("hex");
          const exists = currentArticles.some(a => a.id === id);
          
          if (exists) {
            console.log(`Article already loaded: ${entry.title}`);
            continue;
          }

          // Clean values
          const titleRaw = cleanHtml(entry.title || "عنوان غير متوفر");
          const summaryRaw = cleanHtml(entry.contentSnippet || entry.summary || entry.content || "").slice(0, 400);
          const imageUrl = extractImageUrl(entry);

          // Keyword validation for morocco_ocp to filter irrelevant general articles (if scraping Hespress/Le360)
          let determinedCategory = category;
          if (category === "morocco_ocp") {
            const textToCheck = (titleRaw + " " + summaryRaw).toLowerCase();
            const matchesOcp = KEYWORD_VALIDATION.morocco_ocp.some(kw => textToCheck.includes(kw.toLowerCase()));
            if (!matchesOcp) {
              determinedCategory = "general"; // Re-classify general news
            }
          }

          let ai_titleAr: string | null = null;
          let ai_summaryAr: string | null = null;
          let ai_tags: string[] = [];
          let ai_enhanced = false;

          // Apply Gemini enrichment only under the cap to save quota
          if (geminiCalls < GEMINI_CAP_PER_REFRESH) {
            console.log(`Enriching article via Gemini [${geminiCalls + 1}/${GEMINI_CAP_PER_REFRESH}]: "${titleRaw}"`);
            try {
              const enrichment = await enrichWithGemini(titleRaw, summaryRaw, determinedCategory);
              ai_titleAr = enrichment.titleAr;
              ai_summaryAr = enrichment.summaryAr;
              ai_tags = enrichment.tags;
              ai_enhanced = true;
              geminiCalls++;
              
              // Wait 1.5 seconds after successful API call to avoid triggering RPM (Requests Per Minute) limits
              await delay(1500);
            } catch (apiErr) {
              console.warn("API limit or issue during automatic generation, saving standard draft:", apiErr);
            }
          }

          // Heuristic default translations if cap reached or API failed
          if (!ai_enhanced) {
            ai_titleAr = await translateToArabic(titleRaw);
            ai_summaryAr = await translateToArabic(summaryRaw);
            ai_tags = [determinedCategory === "science" ? "علوم" : determinedCategory === "tech" ? "تكنولوجيا" : "المغرب"];
          }

          const newArticle: Article = {
            id,
            title: titleRaw,
            summary: summaryRaw,
            image_url: imageUrl,
            source_url: entry.link,
            category: determinedCategory,
            published_at: entry.isoDate || entry.pubDate || new Date().toISOString(),
            is_favorite: false,
            ai_titleAr,
            ai_summaryAr,
            ai_tags,
            ai_enhanced
          };

          currentArticles.push(newArticle);
          addedArticles.push(newArticle);
        }
      } catch (feedError: any) {
        console.warn(`[Feed warning] Error refreshing feed ${feedUrl}:`, feedError.message || feedError);
        // Continue with the remaining feeds in this category
      }
    }

    if (addedArticles.length > 0) {
      saveArticles(currentArticles);
    }

    res.json({
      status: "success",
      added_count: addedArticles.length,
      articles: addedArticles
    });

  } catch (error: any) {
    console.error(`Error refreshing category ${category}:`, error);
    res.status(500).json({ status: "error", message: `فشل جلب أو معالجة الأخبار: ${error.message}` });
  }
});

// Background worker: translate historical english articles to Arabic to ensure everything is in Arabic
async function translateOfflineArticles() {
  try {
    const articles = loadArticles();
    let modified = false;
    console.log(`[Migration] Starting background translation migration for ${articles.length} saved articles...`);
    
    for (const article of articles) {
      let updated = false;
      
      if (!article.ai_titleAr || isEnglish(article.ai_titleAr)) {
        console.log(`[Migration] Translating title for article id: ${article.id}`);
        article.ai_titleAr = await translateToArabic(article.title);
        updated = true;
      }
      
      if (!article.ai_summaryAr || isEnglish(article.ai_summaryAr)) {
        console.log(`[Migration] Translating summary for article id: ${article.id}`);
        article.ai_summaryAr = await translateToArabic(article.summary || "");
        updated = true;
      }

      if (!article.ai_tags || article.ai_tags.length === 0) {
        article.ai_tags = [
          article.category === "science" ? "علوم" : 
          article.category === "tech" ? "تكنولوجيا" : "المغرب"
        ];
        updated = true;
      }

      if (updated) {
        modified = true;
        // Sleep slightly to respect rate limits of translation API
        await delay(300);
      }
    }

    if (modified) {
      console.log("[Migration] Saving translated articles to database.");
      saveArticles(articles);
    } else {
      console.log("[Migration] No historical articles require Arabic translation.");
    }
  } catch (err) {
    console.error("[Migration] Error running background translation:", err);
  }
}

// Setup Vite Dev Server / Serve Static Files
async function setupViteAndListen() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`🚀 Smart Arabic News Aggregator server running at http://localhost:${PORT}`);
    // Start background translation migration
    translateOfflineArticles();
  });
}

setupViteAndListen();
