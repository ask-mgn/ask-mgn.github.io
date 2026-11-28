// Service Worker: расписание автобуса № 887 (версия 4).
// Положите файл рядом с index.html, например в папку /askarovo-mgn/ на GitHub Pages.
// Стратегия: кэш сразу (мгновенное открытие и работа без интернета) + фоновое обновление из сети.
var CACHE_NAME = "bus-887-v4";

// Адреса считаем от места, где лежит sw.js, поэтому в подпапке всё работает без «/»
var BASE  = new URL("./", self.location).href;
var INDEX = new URL("./index.html", self.location).href;

// Параметры поиска в кэше: без ?query и без учёта заголовка Vary.
// ignoreVary важен: GitHub Pages отдаёт Vary: Accept-Encoding, а при записи через cache.put('./')
// такого заголовка у запроса нет — без ignoreVary кэш «не находился» и офлайн не открывался.
var MATCH = {ignoreSearch: true, ignoreVary: true};

function noQuery(u){ var x = new URL(u); x.search = ""; x.hash = ""; return x.href; }
function isPageUrl(u){ var n = noQuery(u); return n === BASE || n === INDEX; }

// Ответ с флагом redirected нельзя отдавать на навигацию — пересобираем его
function clean(res){
  if(!res.redirected) return Promise.resolve(res);
  return res.blob().then(function(b){
    return new Response(b, {status: res.status, statusText: res.statusText, headers: res.headers});
  });
}

// Свежая страница из сети: сначала ./index.html, если нет — ./
function fetchPage(mode){
  return fetch("./index.html", {cache: mode}).then(function(res){
    if(res.ok) return res;
    return fetch("./", {cache: mode}).then(function(r2){
      if(!r2.ok) throw new Error("page " + r2.status);
      return r2;
    });
  });
}

// Записываем страницу в кэш под двумя ключами: './' и './index.html'
function storePage(r){
  var a = r.clone(), b = r.clone();   // клонируем сразу, пока тело не прочитано
  return caches.open(CACHE_NAME).then(function(cache){
    return Promise.all([cache.put("./", a), cache.put("./index.html", b)]);
  });
}

// Установка: скачиваем свежую страницу в обход кэша и кладём под обоими ключами
self.addEventListener("install", function(event){
  event.waitUntil(
    fetchPage("reload").then(clean).then(storePage).then(function(){ return self.skipWaiting(); })
  );
});

// Активация: удаляем все старые версии кэша и берём под контроль открытые вкладки
self.addEventListener("activate", function(event){
  event.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.filter(function(k){ return k !== CACHE_NAME; })
                             .map(function(k){ return caches.delete(k); }));
    }).then(function(){ return self.clients.claim(); })
  );
});

// Фоновое обновление кэша
function refresh(req, page){
  if(page){
    return fetchPage("no-cache").then(clean).then(storePage).catch(function(){});
  }
  return fetch(req, {cache: "no-cache"}).then(function(res){
    if(res && res.ok && res.type === "basic"){
      var copy = res.clone();
      return caches.open(CACHE_NAME).then(function(c){ return c.put(req, copy); });
    }
  }).catch(function(){});
}

// Сеть (самый первый визит, когда кэш ещё пуст) с сохранением в кэш
function fromNetwork(event, req, page){
  if(page){
    return fetchPage("no-cache").then(clean).then(function(r){
      event.waitUntil(storePage(r));
      return r;
    });
  }
  return fetch(req).then(function(res){
    if(res && res.ok && res.type === "basic"){
      var copy = res.clone();
      event.waitUntil(caches.open(CACHE_NAME).then(function(c){ return c.put(req, copy); }));
    }
    return res;
  });
}

self.addEventListener("fetch", function(event){
  var req = event.request;
  if(req.method !== "GET") return;
  if(new URL(req.url).origin !== self.location.origin) return;
  var page = req.mode === "navigate" || isPageUrl(req.url);

  event.respondWith(
    caches.match(req, MATCH).then(function(hit){
      if(hit || !page) return hit;
      // для страницы: запасные ключи ./index.html и ./
      return caches.match("./index.html", MATCH).then(function(h){
        return h || caches.match("./", MATCH);
      });
    }).then(function(hit){
      if(hit){
        event.waitUntil(refresh(req, page));   // отдаём из кэша мгновенно, обновляем в фоне
        return hit;
      }
      return fromNetwork(event, req, page);
    }).catch(function(){
      return new Response("Нет подключения к интернету", {
        status: 503, headers: {"Content-Type": "text/plain; charset=utf-8"}
      });
    })
  );
});
