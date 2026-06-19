import React, { useState, useEffect } from "react";
import { 
  Globe, 
  Cpu, 
  Heart, 
  RefreshCw, 
  Search, 
  ExternalLink, 
  Sparkles, 
  Bookmark,
  Atom, 
  X, 
  Calendar,
  Layers,
  CheckCircle,
  AlertCircle
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

type Article = {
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
};

const CATEGORIES = [
  { id: "all", label: "الكل", icon: Globe, color: "from-blue-500 to-indigo-600" },
  { id: "morocco_ocp", label: "المغرب ومجموعة OCP", icon: Atom, color: "from-emerald-500 to-teal-600" },
  { id: "science", label: "علوم موثوقة", icon: Layers, color: "from-purple-500 to-pink-600" },
  { id: "tech", label: "تكنولوجيا", icon: Cpu, color: "from-blue-500 to-cyan-600" },
  { id: "favorites", label: "الأخبار المفضلة", icon: Heart, color: "from-rose-500 to-red-600" }
];

export default function App() {
  const [articles, setArticles] = useState<Article[]>([]);
  const [activeCategory, setActiveCategory] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);
  const [notification, setNotification] = useState<{ message: string; type: "success" | "error" } | null>(null);
  const [enrichingMap, setEnrichingMap] = useState<Record<string, boolean>>({});

  // Fetch articles based on active category
  const fetchArticles = async (category: string) => {
    setLoading(true);
    try {
      const catToFetch = category === "favorites" ? "all" : category;
      const res = await fetch(`/api/articles?category=${catToFetch}&limit=40`);
      if (!res.ok) throw new Error("فشل في جلب البيانات من الخادم");
      
      let data: Article[] = await res.json();
      
      // Filter locally if favorites selected
      if (category === "favorites") {
        data = data.filter(item => item.is_favorite);
      }
      
      setArticles(data);
    } catch (error) {
      console.error(error);
      showNotification("لا يمكن الاتصال بالخادم الآن. يرجى التأكد من تشغيل الخلفية.", "error");
    } finally {
      setLoading(false);
    }
  };

  // Run the scraper for the active category
  const refreshCategory = async () => {
    // If favorites, refresh all categories
    const catToRefresh = activeCategory === "all" || activeCategory === "favorites" ? "morocco_ocp" : activeCategory;
    
    setRefreshing(true);
    showNotification("جاري تشغيل محرك كشط RSS لدقائق معدودة وتصفية الأخبار الأخيرة...", "success");
    
    try {
      const res = await fetch(`/api/refresh/${catToRefresh}`, { method: "POST" });
      if (!res.ok) throw new Error("فشل تحديث الأخبار");
      
      const payload = await res.json();
      const added = payload.added_count || 0;
      
      showNotification(`تم بنجاح! تم العثور على ${added} خبر جديد وجاري تحسينها ذكياً.`, "success");
      
      // Secondary rss pulls for others if we refreshed all
      if (activeCategory === "all") {
        await fetch(`/api/refresh/science`, { method: "POST" });
        await fetch(`/api/refresh/tech`, { method: "POST" });
      }
      
      // Reload current category view
      await fetchArticles(activeCategory);
    } catch (error) {
      console.error(error);
      showNotification("حدث خطأ أثناء الاتصال بالخلفية وتحديث محتوى RSS.", "error");
    } finally {
      setRefreshing(false);
    }
  };

  // Manual enrich single article via POST /api/articles/:id/enrich
  const enrichArticle = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (enrichingMap[id]) return;

    setEnrichingMap(prev => ({ ...prev, [id]: true }));
    showNotification("جاري صياغة ملخص فوري وترجمة إعلامية بذكاء اصطناعي فصيح من Gemini 3.5...", "success");

    try {
      const res = await fetch(`/api/articles/${id}/enrich`, { method: "POST" });
      if (!res.ok) throw new Error("فشل توليد التلخيص");

      const payload = await res.json();
      const updatedArticle = payload.article;

      // Update local set smoothly
      setArticles(prev => prev.map(item => {
        if (item.id === id) {
          return updatedArticle;
        }
        return item;
      }));

      // Update active selection modal if open
      if (selectedArticle && selectedArticle.id === id) {
        setSelectedArticle(updatedArticle);
      }

      showNotification("رائع! تمت تصفية وتلخيص وترجمة المقال بصيغة عربية جذابة وممتازة.", "success");
    } catch (error) {
      console.error(error);
      showNotification("عذراً، محرك الذكاء الاصطناعي مشغول حالياً أو تم استنفاد حيز الاستخدام اليومي الخاص بك.", "error");
    } finally {
      setEnrichingMap(prev => ({ ...prev, [id]: false }));
    }
  };

  // Toggle favorite on server
  const toggleFavorite = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/articles/${id}/favorite`, { method: "POST" });
      if (!res.ok) throw new Error("فشل تحديث المفضلة");
      
      const payload = await res.json();
      
      // Update local state smoothly
      setArticles(prev => prev.map(item => {
        if (item.id === id) {
          return { ...item, is_favorite: payload.is_favorite };
        }
        return item;
      }));

      // If active category is favorites, filter it out immediately with animation
      if (activeCategory === "favorites") {
        setArticles(prev => prev.filter(item => item.id !== id));
      }

      showNotification(payload.is_favorite ? "تمت إضافة المقال إلى المفضلة" : "تمت إزالة المقال من المفضلة", "success");
    } catch (error) {
      console.error(error);
      showNotification("فشل تحديث حالة المفضلة.", "error");
    }
  };

  // Show dynamic banner feedback
  const showNotification = (message: string, type: "success" | "error") => {
    setNotification({ message, type });
    setTimeout(() => {
      setNotification(null);
    }, 5000);
  };

  useEffect(() => {
    fetchArticles(activeCategory);
  }, [activeCategory]);

  // Filter articles based on real-time search term
  const filteredArticles = articles.filter(article => {
    const query = searchTerm.toLowerCase();
    const titleMatch = article.title.toLowerCase().includes(query) || 
                       (article.ai_titleAr && article.ai_titleAr.toLowerCase().includes(query));
    const summaryMatch = article.summary.toLowerCase().includes(query) || 
                         (article.ai_summaryAr && article.ai_summaryAr.toLowerCase().includes(query));
    const tagMatch = article.ai_tags && article.ai_tags.some(t => t.toLowerCase().includes(query));
    return titleMatch || summaryMatch || tagMatch;
  });

  return (
    <div className="min-h-screen bg-neutral-900 text-neutral-100 font-sans selection:bg-emerald-600 selection:text-white" dir="rtl">
      
      {/* Dynamic Notification Toast */}
      <AnimatePresence>
        {notification && (
          <motion.div 
            initial={{ opacity: 0, y: -50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.95 }}
            className={`fixed top-4 left-4 right-4 md:left-auto md:right-4 md:w-96 z-50 p-4 rounded-xl shadow-2xl border text-sm backdrop-blur-md flex items-start gap-3 ${
              notification.type === "success" 
                ? "bg-emerald-950/85 border-emerald-500/50 text-emerald-200" 
                : "bg-rose-950/85 border-rose-500/50 text-rose-200"
            }`}
          >
            {notification.type === "success" ? (
              <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="font-semibold">{notification.type === "success" ? "إشعار النظام" : "تنبيه"}</p>
              <p className="mt-1 opacity-90 leading-relaxed">{notification.message}</p>
            </div>
            <button onClick={() => setNotification(null)} className="mr-auto text-neutral-400 hover:text-neutral-100">
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Styled Ambient Background Gradients */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute top-[-10%] right-[-10%] w-[50vw] h-[50vw] rounded-full bg-emerald-900/10 blur-[120px]" />
        <div className="absolute bottom-[-10%] left-[-10%] w-[50vw] h-[50vw] rounded-full bg-blue-950/15 blur-[120px]" />
      </div>

      {/* Primary Container */}
      <div className="relative z-10 max-w-7xl mx-auto px-4 py-8 md:px-8">
        
        {/* Navigation & Header */}
        <header className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between border-b border-neutral-800/80 pb-8 mb-8">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="bg-emerald-500/10 text-emerald-400 text-xs px-2.5 py-1 rounded-full border border-emerald-500/20 font-medium flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                معزز بالذكاء الاصطناعي Gemini 3.5
              </span>
            </div>
            <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-white flex items-center gap-2">
              مجمّع الأخبار الذكي
            </h1>
            <p className="text-neutral-400 mt-1.5 text-sm md:text-base max-w-2xl">
              منصتك الفورية لمتابعة العلوم والبحث الموثق، التطورات التقنية الذكية، والمستجدات الاقتصادية والصناعية لمجموعة OCP والمغرب.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={refreshCategory}
              disabled={refreshing || loading}
              className={`flex items-center gap-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-medium px-5 py-3 rounded-xl shadow-lg shadow-emerald-900/20 transition-all duration-300 disabled:opacity-50 active:scale-95 text-sm md:text-base cursor-pointer`}
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
              {refreshing ? "جاري كشط الأخبار..." : "تحديث الأخبار الآن"}
            </button>
          </div>
        </header>

        {/* Dashboard Tools: Search, Filter Tabs */}
        <section className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between mb-8 bg-neutral-900/60 p-4 rounded-xl border border-neutral-800/80 backdrop-blur-sm shadow-sm">
          {/* Search Bar */}
          <div className="relative flex-1 max-w-full md:max-w-md">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
            <input
              type="text"
              placeholder="ابحث بالعنوان، الملخص، أو الكلمات الدلالية..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-neutral-950/80 hover:bg-neutral-950 text-neutral-100 hover:border-neutral-700/80 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 rounded-xl pr-10 pl-4 py-2.5 text-sm transitionOutline outline-none border border-neutral-800"
            />
          </div>

          {/* Scrolling Categories Container */}
          <div className="flex gap-2.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none antialiased">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  onClick={() => setActiveCategory(cat.id)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs md:text-sm font-semibold transition-all duration-300 whitespace-nowrap cursor-pointer active:scale-95 ${
                    isActive
                      ? "bg-neutral-800 border-b-2 border-emerald-500 text-white shadow-md shadow-black/30"
                      : "bg-neutral-950/40 border border-neutral-800/80 text-neutral-400 hover:bg-neutral-800/40 hover:text-neutral-200"
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? "text-emerald-400" : "text-neutral-500"}`} />
                  {cat.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Dynamic Articles Grid */}
        <main className="min-h-[400px]">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-24 gap-4">
              <RefreshCw className="w-10 h-10 text-emerald-500 animate-spin" />
              <p className="text-neutral-400 text-sm animate-pulse font-medium">جاري تحديث لوحة الأخبار والتلخيصات الذكية...</p>
            </div>
          ) : filteredArticles.length === 0 ? (
            <div className="bg-neutral-900 border border-dashed border-neutral-800 rounded-2xl py-20 px-4 text-center">
              <p className="text-neutral-400 text-lg mb-4">
                {searchTerm ? "عذراً، لم نجد أي أخبار مطابقة لخيارات بحثك." : "لا توجد أخبار مخزنة حالياً في هذه الفئة."}
              </p>
              {!searchTerm && (
                <button 
                  onClick={refreshCategory} 
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-medium px-6 py-2.5 rounded-xl transition duration-300 shadow-md shadow-emerald-900/30"
                >
                  تفعيل كاشط الأخبار الأولية
                </button>
              )}
            </div>
          ) : (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              <AnimatePresence>
                {filteredArticles.map((article, idx) => {
                  const displayTitle = article.ai_titleAr || article.title;
                  const displaySummary = article.ai_summaryAr || article.summary;
                  
                  return (
                    <motion.article
                      key={article.id}
                      initial={{ opacity: 0, y: 15 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.3, delay: idx * 0.05 }}
                      onClick={() => setSelectedArticle(article)}
                      className="group bg-neutral-950/40 border border-neutral-800/80 rounded-2xl overflow-hidden hover:border-neutral-700/80 transition-all duration-300 shadow-md hover:shadow-xl flex flex-col h-[500px] cursor-pointer"
                    >
                      {/* Card Image banner */}
                      <div className="h-44 bg-neutral-900 overflow-hidden relative shrink-0">
                        {article.image_url ? (
                          <img 
                            src={article.image_url} 
                            alt={displayTitle} 
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                            onError={(e) => {
                              // Hide image on error
                              e.currentTarget.style.display = "none";
                            }}
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-neutral-800 to-neutral-950 flex items-center justify-center text-neutral-700">
                            <Layers className="w-10 h-10 opacity-30" />
                          </div>
                        )}
                        
                        {/* Favorite Button */}
                        <button
                          onClick={(e) => toggleFavorite(article.id, e)}
                          className="absolute top-3 left-3 p-2 rounded-full backdrop-blur-md bg-stone-900/80 hover:bg-stone-900 text-rose-500 shadow-lg border border-neutral-700/40 duration-200 cursor-pointer active:scale-90 z-20"
                        >
                          <Heart className={`w-4 h-4 ${article.is_favorite ? "fill-rose-500" : ""}`} />
                        </button>

                        {/* Category & Status Badges */}
                        <div className="absolute bottom-3 right-3 left-3 flex flex-wrap items-center justify-between pointer-events-none z-10">
                          <span className="bg-neutral-900/90 text-neutral-200 text-[10px] md:text-xs px-2 py-0.5 rounded-md border border-neutral-700/40 font-semibold backdrop-blur-md">
                            {article.category === "morocco_ocp" ? "المغرب ومجموعة OCP" : article.category === "science" ? "علوم" : article.category === "tech" ? "تقنية" : "عام"}
                          </span>
                          {article.ai_enhanced ? (
                            <span className="bg-emerald-950/90 text-emerald-400 text-[9px] md:text-[10px] px-2 py-0.5 rounded-md border border-emerald-500/30 font-semibold backdrop-blur-md flex items-center gap-1">
                              <Sparkles className="w-3 h-3 text-emerald-400 animate-pulse" />
                              مترجم مفسر
                            </span>
                          ) : (
                            <span className="bg-neutral-900/95 text-amber-400 text-[9px] md:text-[10px] px-2 py-0.5 rounded-md border border-amber-500/30 font-semibold backdrop-blur-md">
                              مسودة أولية
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Content body */}
                      <div className="p-5 flex flex-col flex-1 justify-between overflow-hidden">
                        <div>
                          {/* Title */}
                          <h2 className="text-base font-bold text-neutral-100 mb-2.5 line-clamp-2 leading-relaxed group-hover:text-emerald-400 transition duration-200">
                            {displayTitle}
                          </h2>
                          
                          {/* Summary */}
                          <p className="text-neutral-400 text-xs md:text-sm mb-4 line-clamp-3 leading-relaxed">
                            {displaySummary || "لا يوجد ملخص متاح لهذا الخبر في الوقت الحالي."}
                          </p>
                        </div>

                        <div>
                          {/* On-demand translation prompt */}
                          {!article.ai_enhanced && (
                            <button
                              onClick={(e) => enrichArticle(article.id, e)}
                              disabled={enrichingMap[article.id]}
                              className="mb-3.5 w-full bg-emerald-950/40 hover:bg-emerald-900/50 hover:border-emerald-500/50 disabled:opacity-50 text-emerald-300 border border-emerald-500/20 font-bold py-1.5 px-3 rounded-xl text-xs flex items-center justify-center gap-2 transition-all duration-300 active:scale-[0.98]"
                            >
                              <Sparkles className={`w-3.5 h-3.5 text-emerald-400 ${enrichingMap[article.id] ? "animate-spin" : "animate-pulse"}`} />
                              {enrichingMap[article.id] ? "جاري صياغة التلخيص والترجمة..." : "ترجمة وتلخيص بالذكاء الاصطناعي ✨"}
                            </button>
                          )}

                          {/* Smart AI tags from Gemini */}
                          {article.ai_tags && article.ai_tags.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mb-4 max-h-[64px] overflow-hidden">
                              {article.ai_tags.slice(0, 3).map((tag, i) => (
                                <span key={i} className="bg-emerald-950/40 border border-emerald-900/60 text-emerald-400 text-[10px] px-2 py-0.5 rounded-md font-medium">
                                  #{tag}
                                </span>
                              ))}
                              {article.ai_tags.length > 3 && (
                                <span className="text-[10px] text-neutral-400 self-center">+{article.ai_tags.length - 3}</span>
                              )}
                            </div>
                          )}

                          {/* Footer details */}
                          <div className="flex justify-between items-center text-[10px] md:text-xs text-neutral-400 border-t border-neutral-900 pt-3 mt-auto font-mono">
                            <span className="flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5" />
                              {new Date(article.published_at).toLocaleDateString("ar-MA", { day: 'numeric', month: 'short' })}
                            </span>
                            <span className="text-emerald-400 font-bold flex items-center gap-1 group-hover:translate-x-[-2px] transition duration-200">
                              اقرأ التفاصيل الذكية &larr;
                            </span>
                          </div>
                        </div>
                      </div>
                    </motion.article>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
        </main>

        {/* Footer info */}
        <footer className="mt-20 border-t border-neutral-800/80 pt-6 text-center text-xs text-neutral-500 font-mono">
          <p>© {new Date().getFullYear()} مجمع الأخبار الذكي للعلوم والتكنولوجيا. جميع الحقوق محفوظة.</p>
          <p className="mt-1">تم البناء والتجميع محلياً باستعمال خوارزميات الذكاء الاصطناعي وبمحرك قراءة وتلخيص فوري.</p>
        </footer>
      </div>

      {/* Immersive Article Reading Details Dialog */}
      <AnimatePresence>
        {selectedArticle && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4"
            onClick={() => setSelectedArticle(null)}
          >
            <motion.div 
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 15 }}
              transition={{ type: "spring", damping: 25, stiffness: 350 }}
              className="bg-neutral-950 border border-neutral-800 rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh] text-right"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="relative h-64 bg-neutral-900 shrink-0">
                {selectedArticle.image_url ? (
                  <img 
                    src={selectedArticle.image_url} 
                    alt={selectedArticle.ai_titleAr || selectedArticle.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-neutral-800 to-neutral-950 flex items-center justify-center text-neutral-700">
                    <Layers className="w-16 h-16 opacity-20" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                
                {/* Close Button */}
                <button 
                  onClick={() => setSelectedArticle(null)}
                  className="absolute top-4 left-4 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white hover:scale-115 active:scale-95 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>

                {/* Badge Category */}
                <span className="absolute bottom-4 right-4 bg-emerald-600 text-white text-xs px-3 py-1 rounded-md font-bold border border-emerald-500/30">
                  {selectedArticle.category === "morocco_ocp" ? "المغرب ومجموعة OCP" : selectedArticle.category === "science" ? "علوم" : selectedArticle.category === "tech" ? "تقنية" : "عام"}
                </span>
              </div>

              {/* Modal Core Contents */}
              <div className="p-6 overflow-y-auto space-y-6 flex-1">
                <div>
                  <h2 className="text-xl md:text-2xl font-extrabold text-white leading-relaxed">
                    {selectedArticle.ai_titleAr || selectedArticle.title}
                  </h2>
                  <div className="flex gap-4 text-xs font-mono text-neutral-400 mt-2">
                    <span>تاريخ النشر: {new Date(selectedArticle.published_at).toLocaleString("ar-MA")}</span>
                  </div>
                </div>

                {/* Intelligent AI analysis section */}
                <div className="bg-neutral-900/60 rounded-2xl p-5 border border-neutral-800 space-y-4">
                  <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                    <Sparkles className="w-4 h-4 animate-bounce" />
                    {selectedArticle.ai_enhanced 
                      ? "تحليل وتلخيص ذكي بواسطة Gemini 3.5:" 
                      : "ترجمة فورية للمحتوى (انقر لصياغة معززة بالكامل بواسطة Gemini 3.5):"}
                  </div>
                  
                  <p className="text-neutral-200 text-sm md:text-base leading-relaxed">
                    {selectedArticle.ai_summaryAr || selectedArticle.summary}
                  </p>

                  {!selectedArticle.ai_enhanced && (
                    <div className="space-y-3 pt-3 border-t border-neutral-800/60">
                      <p className="text-neutral-400 text-xs leading-relaxed">
                        هذا الخبر مترجم حالياً بصيغة مغذي الأخبار الأصلية. يمكنك توليد ترجمة فائقة الدقة، وصياغة إعلامية بليغة باللغة العربية مع ملخص ذكي وعلامات دلالية فورياً بالذكاء الاصطناعي:
                      </p>
                      <button
                        onClick={() => enrichArticle(selectedArticle.id)}
                        disabled={enrichingMap[selectedArticle.id]}
                        className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold py-2.5 px-4 rounded-xl text-xs md:text-sm flex items-center justify-center gap-2 transition duration-300 active:scale-[0.98] cursor-pointer"
                      >
                        <Sparkles className={`w-4 h-4 ${enrichingMap[selectedArticle.id] ? "animate-spin" : "animate-pulse"}`} />
                        {enrichingMap[selectedArticle.id] ? "جاري الترجمة والصياغة الرقمية من Gemini..." : "تحديث وتفعيل الصياغة الذكية بـ Gemini الآن ✨"}
                      </button>
                    </div>
                  )}

                  {/* Original Translation Note */}
                  {selectedArticle.category === "science" && selectedArticle.ai_enhanced && selectedArticle.title !== selectedArticle.ai_titleAr && (
                    <div className="text-xs text-neutral-400 border-t border-neutral-800 pt-3 mt-3">
                      <p className="font-semibold text-neutral-300">ملاحظة الترجمة التلقائية للعربية:</p>
                      <p className="italic mt-1">تمت ترجمة معطيات المقال الأصلي الوارد بالإنجليزية بدقة للحفاظ على صحة المضمون العلمي.</p>
                    </div>
                  )}
                </div>

                {/* Keywords Tag List */}
                {selectedArticle.ai_tags && selectedArticle.ai_tags.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold text-neutral-400 mb-2">الدلالات والمواضيع ذات الصلة:</h3>
                    <div className="flex flex-wrap gap-2">
                      {selectedArticle.ai_tags.map((tag, i) => (
                        <span key={i} className="bg-neutral-900 text-neutral-300 text-xs px-3 py-1.5 rounded-lg border border-neutral-800">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  </div>
                )}


              </div>

              {/* Action buttons footer */}
              <div className="p-4 bg-neutral-900/40 border-t border-neutral-900 flex justify-between gap-3 shrink-0">
                <button
                  onClick={(e) => toggleFavorite(selectedArticle.id, e)}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-semibold transition active:scale-95 duration-200 cursor-pointer ${
                    selectedArticle.is_favorite 
                      ? "bg-rose-950/40 border-rose-800 text-rose-400 hover:bg-rose-900/50"
                      : "bg-neutral-900 border-neutral-850 text-neutral-300 hover:bg-neutral-800"
                  }`}
                >
                  <Heart className={`w-4 h-4 ${selectedArticle.is_favorite ? "fill-current" : ""}`} />
                  {selectedArticle.is_favorite ? "مسجل بالمفضلة" : "حفظ للمفضلة"}
                </button>

                <a 
                  href={selectedArticle.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-5 py-2.5 rounded-xl text-sm transition active:scale-95 duration-200"
                >
                  اقرأ المصدر الأصلي
                  <ExternalLink className="w-4 h-4" />
                </a>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}
