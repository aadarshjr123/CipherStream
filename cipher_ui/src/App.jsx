import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import {
  ArrowLeft,
  BarChart3,
  Captions,
  CheckCircle2,
  Clapperboard,
  Clock3,
  CloudUpload,
  Cpu,
  Database,
  Film,
  Folder,
  FolderPlus,
  GitBranch,
  Home,
  KeyRound,
  Lock,
  LogOut,
  Play,
  Server,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  X
} from "lucide-react";

const API = import.meta.env.VITE_API_URL || "http://localhost:8000";

function apiUrl(pathname, query = {}) {
  const url = new URL(pathname, API);

  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, value);
    }
  });

  return url.toString();
}

function sanitizePath(value) {
  const raw = String(value || "").trim();
  if (!raw || raw === ".") return "";

  return raw
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => part !== "." && part !== "..")
    .join("/");
}

function sanitizeVideoId(value) {
  const raw = String(value || "").trim();
  return /^[a-zA-Z0-9_-]{8,80}$/.test(raw) ? raw : "";
}

function normalizeView(value) {
  if (value === "demo" || value === "login" || value === "library" || value === "showcase") {
    return value;
  }

  return "home";
}

function readRoute() {
  const params = new URLSearchParams(window.location.search);

  return {
    path: sanitizePath(params.get("path")),
    view: normalizeView(params.get("view")),
    watch: sanitizeVideoId(params.get("watch"))
  };
}

function writeRoute({ path = "", view = "home", watch = "" }, mode = "push") {
  const params = new URLSearchParams();
  const cleanPath = sanitizePath(path);
  const cleanWatch = sanitizeVideoId(watch);
  const cleanView = normalizeView(view);

  if (cleanView === "login") {
    params.set("view", "login");
  } else {
    if (cleanView !== "home") params.set("view", cleanView);
    if (cleanPath) params.set("path", cleanPath);
    if (cleanWatch) params.set("watch", cleanWatch);
  }

  const next = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;

  if (`${window.location.pathname}${window.location.search}` === next) return;

  if (mode === "replace") {
    window.history.replaceState(null, "", next);
  } else {
    window.history.pushState(null, "", next);
  }
}

function getRoleFromToken(token) {
  if (!token) return null;

  try {
    const payload = JSON.parse(atob(token.split(".")[1]));
    return payload.role || null;
  } catch {
    return null;
  }
}

function getStatusLabel(status) {
  if (status === "completed") return "Completed";
  if (status === "in_progress") return "Continue";
  return "New";
}

function getStatusClass(status) {
  if (status === "completed") return "border-emerald-400/30 bg-emerald-400/12 text-emerald-200";
  if (status === "in_progress") return "border-sky-400/30 bg-sky-400/12 text-sky-200";
  return "border-red-400/30 bg-red-500/12 text-red-100";
}

function getTitle(item) {
  return item?.name || item?.title || "Untitled";
}

function getWatchActionLabel(item) {
  if (item?.status === "in_progress" || item?.watched > 3) return "Continue";
  return "Play";
}

export default function App() {
  const initialRoute = useMemo(() => readRoute(), []);
  const [token, setToken] = useState(localStorage.getItem("token") || "");
  const [items, setItems] = useState([]);
  const [path, setPath] = useState(initialRoute.path);
  const [view, setView] = useState(initialRoute.view === "login" ? "home" : initialRoute.view);
  const [videoUrl, setVideoUrl] = useState("");
  const [role, setRole] = useState(() => getRoleFromToken(localStorage.getItem("token") || ""));
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [uploads, setUploads] = useState([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [aiSuggestion, setAiSuggestion] = useState("");
  const [currentVideoId, setCurrentVideoId] = useState(null);
  const [currentVideoPath, setCurrentVideoPath] = useState("");
  const [continueWatching, setContinueWatching] = useState([]);
  const videoRef = useRef(null);
  const debounceTimer = useRef(null);
  const resumeTimeRef = useRef(0);
  const routeWatchRef = useRef(initialRoute.watch);

  const folders = useMemo(() => items.filter((item) => item.type === "folder"), [items]);
  const videos = useMemo(() => items.filter((item) => item.type === "video"), [items]);
  const featured = continueWatching[0] || videos[0] || null;
  const isPublicDemo = view === "demo";
  const isShowcase = view === "showcase";

  const handleAuthExpired = useCallback(() => {
    setToken("");
    setRole(null);
    setItems([]);
    setContinueWatching([]);
    setVideoUrl("");
    setUploads([]);
    localStorage.removeItem("token");
    setError("Session expired. Please log in again.");
    writeRoute({ view: "login" }, "replace");
  }, []);

  const navigatePath = useCallback((nextPath, mode = "push") => {
    const cleanPath = sanitizePath(nextPath);
    setPath(cleanPath);
    setView(isPublicDemo || isShowcase ? "demo" : "library");
    setVideoUrl("");
    setCurrentVideoId(null);
    setCurrentVideoPath("");
    routeWatchRef.current = "";
    writeRoute({ path: cleanPath, view: isPublicDemo || isShowcase ? "demo" : "library" }, mode);
  }, [isPublicDemo, isShowcase]);

  const navigateView = useCallback((nextView, mode = "push") => {
    const requestedView = normalizeView(nextView);
    const cleanView = requestedView === "home" && (isPublicDemo || isShowcase) ? "demo" : requestedView;
    setView(cleanView);
    setVideoUrl("");
    setCurrentVideoId(null);
    setCurrentVideoPath("");
    routeWatchRef.current = "";

    if (cleanView === "home") {
      setPath("");
      writeRoute({ view: "home" }, mode);
      return;
    }

    writeRoute({
      path,
      view: cleanView
    }, mode);
  }, [isPublicDemo, isShowcase, path]);

  const load = useCallback(async () => {
    if (!token && !isPublicDemo) return;
    if (isShowcase) return;

    if (isPublicDemo) {
      const res = await fetch(apiUrl("/public/list", { path }));

      if (!res.ok) {
        setItems([]);
        return;
      }

      const data = await res.json();
      setItems(Array.isArray(data) ? data : []);
      return;
    }

    const res = await fetch(apiUrl("/list", { path }), {
      headers: {
        Authorization: "Bearer " + token
      }
    });

    if (res.status === 401) {
      handleAuthExpired();
      return;
    }

    if (!res.ok) {
      setItems([]);
      return;
    }

    const data = await res.json();
    setItems(Array.isArray(data) ? data : []);
  }, [handleAuthExpired, isPublicDemo, isShowcase, path, token]);

  const loadDashboard = useCallback(async () => {
    if (!token && !isPublicDemo) return;
    if (isShowcase) return;

    if (isPublicDemo) {
      const listRes = await fetch(apiUrl("/public/list", { path }));

      if (!listRes.ok) {
        setItems([]);
        setContinueWatching([]);
        return;
      }

      const listData = await listRes.json();
      setItems(Array.isArray(listData) ? listData : []);
      setContinueWatching([]);
      return;
    }

    const [listRes, progressRes] = await Promise.all([
      fetch(apiUrl("/list", { path }), {
        headers: {
          Authorization: "Bearer " + token
        }
      }),
      fetch(`${API}/continue-watching`, {
        headers: {
          Authorization: "Bearer " + token
        }
      })
    ]);

    if (listRes.status === 401 || progressRes.status === 401) {
      handleAuthExpired();
      return;
    }

    if (!listRes.ok || !progressRes.ok) {
      setItems([]);
      setContinueWatching([]);
      return;
    }

    const listData = await listRes.json();
    const progressData = await progressRes.json();

    setItems(Array.isArray(listData) ? listData : []);
    setContinueWatching(Array.isArray(progressData) ? progressData : []);
  }, [handleAuthExpired, isPublicDemo, isShowcase, path, token]);

  async function fetchAiSuggestion(value) {
    clearTimeout(debounceTimer.current);

    debounceTimer.current = setTimeout(async () => {
      if (!value.trim()) {
        setAiSuggestion("");
        return;
      }

      const res = await fetch(
        `${API}/folder-suggestion?title=${encodeURIComponent(value)}`,
        {
          headers: {
            Authorization: "Bearer " + token
          }
        }
      );

      if (res.status === 401) {
        handleAuthExpired();
        return;
      }

      if (!res.ok) return;

      const data = await res.json();
      setAiSuggestion(data.suggestion);
    }, 400);
  }

  function formatDuration(seconds) {
    if (!seconds) return "";

    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);

    if (hrs > 0) return `${hrs}h ${mins}m`;
    return `${mins}m`;
  }

  async function login() {
    setError("");

    const res = await fetch(apiUrl("/login"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ username, password })
    });

    if (!res.ok) {
      setError("Invalid credentials");
      return;
    }

    const data = await res.json();

    setRole(data.role);
    setToken(data.access_token);
    localStorage.setItem("token", data.access_token);
    setView("home");
    writeRoute({ path, view: "home" }, "replace");
  }

  async function createFolder() {
    if (!newFolderName.trim()) return;

    const formData = new FormData();
    formData.append("name", newFolderName);
    formData.append("path", path);

    await fetch(`${API}/create-folder`, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token
      },
      body: formData
    });

    setNewFolderName("");
    load();
  }

  function logout() {
    setToken("");
    setRole(null);
    setItems([]);
    setContinueWatching([]);
    setVideoUrl("");
    setUploads([]);
    setCurrentVideoId(null);
    setCurrentVideoPath("");
    setView("home");
    localStorage.removeItem("token");
    writeRoute({ view: "login" });
  }

  function openPublicDemo() {
    setError("");
    setPath("");
    setView("demo");
    setVideoUrl("");
    setCurrentVideoId(null);
    setCurrentVideoPath("");
    routeWatchRef.current = "";
    writeRoute({ view: "demo" }, "replace");
  }

  function openShowcase() {
    setError("");
    setPath("");
    setView("showcase");
    setVideoUrl("");
    setCurrentVideoId(null);
    setCurrentVideoPath("");
    routeWatchRef.current = "";
    writeRoute({ view: "showcase" }, "push");
  }

  function openLogin() {
    setError("");
    setPath("");
    setView("home");
    setVideoUrl("");
    setCurrentVideoId(null);
    setCurrentVideoPath("");
    routeWatchRef.current = "";
    writeRoute({ view: "login" }, "replace");
  }

  async function deleteFolder(name) {
    if (!window.confirm("Delete this folder and ALL contents?")) return;

    await fetch(apiUrl("/delete-folder", { name, path }), {
      method: "DELETE",
      headers: {
        Authorization: "Bearer " + token
      }
    });

    load();
  }

  async function deleteVideo(id) {
    await fetch(apiUrl(`/delete/${id}`, { path }), {
      method: "DELETE",
      headers: {
        Authorization: "Bearer " + token
      }
    });

    load();
  }

  async function wipeMediaLibrary() {
    const confirmed = window.confirm(
      "Wipe all folders, videos, thumbnails, and watch progress? User accounts will stay."
    );

    if (!confirmed) return;

    const typed = window.prompt('Type "WIPE" to confirm media library reset.');
    if (typed !== "WIPE") return;

    const res = await fetch(apiUrl("/admin/media"), {
      method: "DELETE",
      headers: {
        Authorization: "Bearer " + token
      }
    });

    if (res.status === 401) {
      handleAuthExpired();
      return;
    }

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      window.alert(data.detail || "Could not wipe media library");
      return;
    }

    setItems([]);
    setContinueWatching([]);
    setVideoUrl("");
    setCurrentVideoId(null);
    setCurrentVideoPath("");
    setPath("");
    setView("home");
    writeRoute({ view: "home" }, "replace");
  }

  const startUpload = async () => {
    for (let file of selectedFiles) {
      await uploadFiles(file);
    }

    setSelectedFiles([]);
  };

  const dismissUpload = useCallback((id) => {
    setUploads(prev => prev.filter((upload) => upload.id !== id));
  }, []);

  useEffect(() => {
    if ((!token && !isPublicDemo) || isShowcase) return;

    queueMicrotask(loadDashboard);
  }, [isPublicDemo, isShowcase, loadDashboard, token]);

  const uploadFiles = (file) => {
    return new Promise((resolve) => {
      const id = Date.now() + file.name;

      setUploads(prev => [
        ...prev,
        { id, name: file.name, progress: 0, status: "uploading" }
      ]);

      const xhr = new XMLHttpRequest();

      xhr.open("POST", `${API}/upload`);
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);

      xhr.upload.onprogress = (e) => {
        const percent = Math.round((e.loaded / e.total) * 100);

        setUploads(prev =>
          prev.map(u =>
            u.id === id ? { ...u, progress: percent } : u
          )
        );
      };

      xhr.onload = () => {
        if (xhr.status === 401) {
          handleAuthExpired();
          resolve();
          return;
        }

        if (xhr.status >= 400) {
          setUploads(prev =>
            prev.map(u =>
              u.id === id ? { ...u, status: "error" } : u
            )
          );
          resolve();
          return;
        }

        const res = JSON.parse(xhr.responseText);

        if (res.message === "duplicate") {
          setUploads(prev =>
            prev.map(u =>
              u.id === id ? { ...u, status: "duplicate" } : u
            )
          );
          resolve();
          return;
        }

        pollStatus(res.video_id, id, resolve);
      };

      xhr.onerror = () => {
        setUploads(prev =>
          prev.map(u =>
            u.id === id ? { ...u, status: "error" } : u
          )
        );
        resolve();
      };

      const formData = new FormData();
      formData.append("file", file);
      formData.append("path", path);

      xhr.send(formData);
    });
  };

  useEffect(() => {
    const timers = uploads
      .filter((upload) => ["done", "error", "duplicate"].includes(upload.status))
      .map((upload) => setTimeout(() => {
        dismissUpload(upload.id);
      }, 6500));

    return () => {
      timers.forEach(clearTimeout);
    };
  }, [dismissUpload, uploads]);

  async function pollStatus(videoId, uploadId, onDone) {
    const interval = setInterval(async () => {
      const res = await fetch(
        apiUrl(`/status/${videoId}`, { path })
      );

      const data = await res.json();

      if (data.status === "ready") {
        setUploads(prev =>
          prev.map(u =>
            u.id === uploadId ? { ...u, status: "done" } : u
          )
        );

        clearInterval(interval);
        load();
        onDone?.();
      }
    }, 2000);
  }

  function handleDrop(e) {
    e.preventDefault();

    const files = e.dataTransfer.files;
    setSelectedFiles([...files]);

    for (let file of files) {
      uploadFiles(file);
    }
  }

  function handleDragOver(e) {
    e.preventDefault();
  }

  const savePlaybackProgress = useCallback((videoId = currentVideoId) => {
    const video = videoRef.current;

    if (isPublicDemo || !video || !videoId || !token || !video.currentTime) return Promise.resolve();

    return fetch(`${API}/progress`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token
      },
      body: JSON.stringify({
        video_id: videoId,
        time: video.currentTime
      }),
      keepalive: true
    }).catch(() => {});
  }, [currentVideoId, isPublicDemo, token]);

  const play = useCallback(async (id, customPath = null, options = {}) => {
    const syncRoute = options.syncRoute !== false;
    const finalPath = customPath !== null ? customPath : path;
    const cleanVideoId = sanitizeVideoId(id);
    const cleanPath = sanitizePath(finalPath);

    if (!cleanVideoId) {
      setError("Invalid video id");
      return;
    }

    const headers = token ? { Authorization: "Bearer " + token } : {};
    const playEndpoint = isPublicDemo ? "/public/play" : "/play";

    const [res, progressRes] = await Promise.all([
      fetch(apiUrl(playEndpoint, { video_id: cleanVideoId, path: cleanPath }), { headers }),
      isPublicDemo
        ? Promise.resolve({ ok: true, status: 200, json: async () => ({ time: 0 }) })
        : fetch(apiUrl(`/progress/${cleanVideoId}`), { headers })
    ]);

    if (!res.ok || !progressRes.ok) {
      if (res.status === 401 || progressRes.status === 401) {
        handleAuthExpired();
        return;
      }

      setError("Could not start playback");
      return;
    }

    const data = await res.json();
    const progressData = await progressRes.json().catch(() => ({ time: 0 }));
    const savedTime = Number(progressData.time) || 0;

    resumeTimeRef.current = savedTime > 3 ? savedTime : 0;
    setVideoUrl(data.url);
    setCurrentVideoId(cleanVideoId);
    setCurrentVideoPath(cleanPath);
    setPath(cleanPath);
    routeWatchRef.current = cleanVideoId;
    if (syncRoute) {
      writeRoute({ path: cleanPath, view: isPublicDemo ? "demo" : view, watch: cleanVideoId });
    }
  }, [handleAuthExpired, isPublicDemo, path, token, view]);

  const closePlayer = useCallback((mode = "push") => {
    savePlaybackProgress().finally(() => {
      setTimeout(loadDashboard, 250);
    });
    setVideoUrl("");
    setCurrentVideoId(null);
    setCurrentVideoPath("");
    resumeTimeRef.current = 0;
    routeWatchRef.current = "";
    writeRoute({ path, view: isPublicDemo ? "demo" : view }, mode);
  }, [isPublicDemo, loadDashboard, path, savePlaybackProgress, view]);

  useEffect(() => {
    if (!token && !isPublicDemo && !isShowcase) {
      writeRoute({ view: "login" }, "replace");
      return;
    }

    const route = readRoute();
    if (token && route.view === "login") {
      writeRoute({ path, view: isPublicDemo ? "demo" : view }, "replace");
    }
  }, [isPublicDemo, isShowcase, path, token, view]);

  useEffect(() => {
    function handlePopState() {
      const route = readRoute();
      const routeIsPublicDemo = route.view === "demo";

      if ((!token && !routeIsPublicDemo && route.view !== "showcase") || route.view === "login") {
        setPath(route.path);
        setView(route.view === "login" ? "home" : route.view);
        setVideoUrl("");
        setCurrentVideoId(null);
        setCurrentVideoPath("");
        routeWatchRef.current = "";
        return;
      }

      setPath(route.path);
      setView(route.view);

      if (route.watch) {
        play(route.watch, route.path, { syncRoute: false });
      } else {
        savePlaybackProgress().finally(() => {
          setTimeout(loadDashboard, 250);
        });
        setVideoUrl("");
        setCurrentVideoId(null);
        setCurrentVideoPath("");
        routeWatchRef.current = "";
      }
    }

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [loadDashboard, play, savePlaybackProgress, token]);

  useEffect(() => {
    if ((!token && !isPublicDemo) || isShowcase || !routeWatchRef.current) return;

    play(routeWatchRef.current, path, { syncRoute: false });
  }, [isPublicDemo, isShowcase, path, play, token]);

  useEffect(() => {
    if (!videoUrl) return;

    const video = videoRef.current;
    if (!video) return;

    let hls;
    let didPlay = false;
    let didSeek = false;

    const applyResumeTime = () => {
      const resumeTime = resumeTimeRef.current;
      if (
        !didSeek &&
        resumeTime > 3 &&
        Number.isFinite(video.duration) &&
        resumeTime < video.duration - 2
      ) {
        didSeek = true;
        video.currentTime = resumeTime;
      }
    };

    const startPlayback = () => {
      applyResumeTime();

      if (didPlay) return;
      didPlay = true;

      video.play().catch(() => {});
    };

    if (Hls.isSupported()) {
      hls = new Hls();
      hls.loadSource(videoUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, startPlayback);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = videoUrl;
    }

    video.addEventListener("durationchange", applyResumeTime);
    video.addEventListener("loadedmetadata", startPlayback);
    video.addEventListener("canplay", startPlayback);

    const enableSubs = () => {
      const tracks = video.textTracks;

      if (tracks && tracks.length > 0) {
        for (let i = 0; i < tracks.length; i++) {
          tracks[i].mode = "showing";
        }
      }
    };

    setTimeout(enableSubs, 500);

    return () => {
      if (hls) hls.destroy();
      video.removeEventListener("durationchange", applyResumeTime);
      video.removeEventListener("loadedmetadata", startPlayback);
      video.removeEventListener("canplay", startPlayback);
      video.removeAttribute("src");
      video.load();
    };
  }, [videoUrl]);

  useEffect(() => {
    const video = videoRef.current;

    if (!video || !currentVideoId) return;

    const interval = setInterval(() => {
      savePlaybackProgress(currentVideoId);
    }, 5000);

    const saveCurrentVideo = () => {
      savePlaybackProgress(currentVideoId);
    };

    video.addEventListener("pause", saveCurrentVideo);
    video.addEventListener("ended", saveCurrentVideo);
    window.addEventListener("beforeunload", saveCurrentVideo);

    return () => {
      clearInterval(interval);
      saveCurrentVideo();
      video.removeEventListener("pause", saveCurrentVideo);
      video.removeEventListener("ended", saveCurrentVideo);
      window.removeEventListener("beforeunload", saveCurrentVideo);
    };
  }, [currentVideoId, savePlaybackProgress, videoUrl]);

  if (isShowcase) {
    return (
      <ShowcasePage
        onAdminLogin={openLogin}
        onDemo={openPublicDemo}
      />
    );
  }

  if (!token && !isPublicDemo) {
    return (
      <main className="min-h-screen overflow-hidden bg-[#050505] text-white">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_15%,rgba(229,9,20,0.28),transparent_34%),radial-gradient(circle_at_78%_4%,rgba(56,189,248,0.18),transparent_28%),linear-gradient(140deg,#050505_0%,#121214_48%,#050505_100%)]" />
        <section className="relative flex min-h-screen items-center justify-center px-5 py-10">
          <div className="w-full max-w-[440px] rounded-[28px] border border-white/12 bg-black/58 p-5 shadow-2xl shadow-black/60 backdrop-blur-2xl sm:p-8">
            <div className="mb-8 flex items-center gap-3">
              <div className="grid size-11 place-items-center rounded-xl bg-red-600 shadow-lg shadow-red-950/40">
                <Clapperboard size={24} strokeWidth={2.4} />
              </div>
              <div className="text-left">
                <p className="text-xs font-semibold uppercase tracking-[0.26em] text-red-200">CipherStream</p>
                <h1 className="mt-1 text-2xl font-semibold text-white">Sign in to watch</h1>
              </div>
            </div>

            <div className="space-y-3">
              <label className="block text-left text-xs font-medium uppercase tracking-[0.18em] text-white/45">
                Username
              </label>
              <input
                type="text"
                placeholder="admin"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="h-13 w-full rounded-xl border border-white/10 bg-white/[0.07] px-4 text-base text-white outline-none transition placeholder:text-white/28 focus:border-white/35 focus:bg-white/[0.1]"
              />
            </div>

            <div className="mt-5 space-y-3">
              <label className="block text-left text-xs font-medium uppercase tracking-[0.18em] text-white/45">
                Password
              </label>
              <input
                type="password"
                placeholder="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") login();
                }}
                className="h-13 w-full rounded-xl border border-white/10 bg-white/[0.07] px-4 text-base text-white outline-none transition placeholder:text-white/28 focus:border-white/35 focus:bg-white/[0.1]"
              />
            </div>

            <button
              onClick={login}
              className="mt-7 flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-white text-sm font-bold text-black transition hover:bg-red-600 hover:text-white focus:outline-none focus:ring-2 focus:ring-red-500"
            >
              <Play size={17} fill="currentColor" />
              Continue
            </button>

            <button
              onClick={openPublicDemo}
              className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.07] text-sm font-bold text-white transition hover:bg-white/14 focus:outline-none focus:ring-2 focus:ring-white/25"
            >
              <Film size={17} />
              View recruiter demo
            </button>

            <button
              onClick={openShowcase}
              className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-sky-200/18 bg-sky-200/10 text-sm font-bold text-sky-50 transition hover:bg-sky-200/16 focus:outline-none focus:ring-2 focus:ring-sky-200/25"
            >
              <GitBranch size={17} />
              View build story
            </button>

            {error && (
              <div className="mt-4 rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-sm text-red-100">
                {error}
              </div>
            )}
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#050505] text-white">
      <header className="fixed inset-x-0 top-0 z-40 border-b border-white/8 bg-black/55 backdrop-blur-2xl">
        <div className="mx-auto flex h-auto max-w-[1760px] flex-col gap-3 px-4 py-3 sm:px-6 lg:h-18 lg:flex-row lg:items-center lg:justify-between lg:px-10">
          <div className="flex min-w-0 items-center justify-between gap-4">
            <button
              onClick={() => navigateView("home")}
              className="flex min-w-0 items-center gap-3"
              title="Home"
            >
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-600 shadow-lg shadow-red-950/35">
                <Clapperboard size={22} strokeWidth={2.4} />
              </div>
              <div className="min-w-0 text-left">
                <div className="text-lg font-semibold leading-none text-white sm:text-xl">CipherStream</div>
                <div className="mt-1 hidden text-xs uppercase tracking-[0.22em] text-white/38 sm:block">Private cinema</div>
              </div>
            </button>

            <div className="flex items-center gap-2 lg:hidden">
              <RoleBadge role={isPublicDemo ? "demo" : role} />
              {isPublicDemo ? (
                <IconButton title="Admin login" onClick={openLogin}>
                  <UserRound size={18} />
                </IconButton>
              ) : (
                <IconButton title="Logout" onClick={logout}>
                  <LogOut size={18} />
                </IconButton>
              )}
            </div>
          </div>

          <nav className="cipher-app__scroller--hidden flex items-center gap-2 overflow-x-auto text-sm text-white/62">
            <NavPill active={view === "home" || isPublicDemo} icon={<Home size={16} />} label="Watch Now" onClick={() => navigateView("home")} />
            <NavPill active={isShowcase} icon={<GitBranch size={16} />} label="Build Story" onClick={openShowcase} />
            {path && (
              <span className="flex h-10 shrink-0 items-center gap-2 rounded-full border border-white/8 bg-white/[0.04] px-4 text-white/66">
                <Folder size={16} />
                {path}
              </span>
            )}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            <RoleBadge role={isPublicDemo ? "demo" : role} />
            {isPublicDemo ? (
              <button
                onClick={openLogin}
                className="flex h-10 items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-4 text-sm font-medium text-white/78 transition hover:bg-white/12"
              >
                <UserRound size={16} />
                Admin login
              </button>
            ) : (
              <button
                onClick={logout}
                className="flex h-10 items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-4 text-sm font-medium text-white/78 transition hover:bg-white/12"
              >
                <LogOut size={16} />
                Logout
              </button>
            )}
          </div>
        </div>
      </header>

      <section className="relative min-h-[660px] overflow-hidden pt-32 sm:pt-36 lg:pt-20">
        {featured?.thumbnail_url ? (
          <img
            src={featured.thumbnail_url}
            alt=""
            className="absolute inset-0 size-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-[linear-gradient(120deg,#151515,#2b0609_42%,#05222e)]" />
        )}
        <div className="absolute inset-0 bg-[linear-gradient(90deg,#050505_0%,rgba(5,5,5,0.88)_26%,rgba(5,5,5,0.44)_55%,rgba(5,5,5,0.08)_100%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,5,5,0.68)_0%,rgba(5,5,5,0.08)_28%,rgba(5,5,5,0.1)_62%,#050505_100%)]" />
        <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#050505] to-transparent" />

        <div className="relative mx-auto flex max-w-[1760px] px-4 pb-16 sm:px-6 lg:px-10 lg:pt-24">
          <div className="flex min-h-[460px] max-w-4xl flex-col justify-end">
            <div className="mb-5 inline-flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/[0.08] px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-white/70 backdrop-blur">
              <Sparkles size={14} className="text-red-300" />
              Stream in progress
            </div>
            <h1 className="max-w-4xl break-words text-4xl font-black leading-[1.02] text-white sm:text-6xl lg:text-7xl">
              {featured ? getTitle(featured) : "Your cinematic library"}
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-white/68 sm:text-lg">
              A private streaming room for secure HLS playback, signed sessions, AI-assisted organization, and watch progress across your library.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              {featured && (
                <button
                  onClick={() => play(featured.id, featured.path ?? path)}
                  className="flex h-12 items-center gap-2 rounded-full bg-white px-6 text-sm font-bold text-black shadow-xl shadow-black/30 transition hover:scale-[1.02] hover:bg-red-600 hover:text-white"
                >
                  <Play size={18} fill="currentColor" />
                  {getWatchActionLabel(featured)}
                </button>
              )}
              {path && (
                <button
                  onClick={() => navigatePath(path.split("/").slice(0, -1).join("/"))}
                  className="flex h-12 items-center gap-2 rounded-full border border-white/12 bg-white/[0.08] px-5 text-sm font-semibold text-white/85 backdrop-blur transition hover:bg-white/14"
                >
                  <ArrowLeft size={18} />
                  Back
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="relative z-10 mx-auto max-w-[1760px] px-4 pb-16 sm:px-6 lg:px-10">
        {role === "admin" && !isPublicDemo && (
          <AdminStudio
            aiSuggestion={aiSuggestion}
            createFolder={createFolder}
            fetchAiSuggestion={fetchAiSuggestion}
            handleDragOver={handleDragOver}
            handleDrop={handleDrop}
            newFolderName={newFolderName}
            path={path}
            selectedFiles={selectedFiles}
            setAiSuggestion={setAiSuggestion}
            setNewFolderName={setNewFolderName}
            setSelectedFiles={setSelectedFiles}
            startUpload={startUpload}
            wipeMediaLibrary={wipeMediaLibrary}
          />
        )}

        {path && (
          <div className="mb-7 flex flex-wrap items-center gap-2 text-sm text-white/58">
            <button
              onClick={() => navigateView("home")}
              className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-3 py-2 transition hover:bg-white/10"
            >
              <Home size={16} />
              Home
            </button>
            <span>/</span>
            <span className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-2 text-white/78">{path}</span>
          </div>
        )}

        {continueWatching.length > 0 && (
          <Rail title="Continue Watching" eyebrow="Pick up instantly" icon={<Clock3 size={18} />}>
            {continueWatching.map((item) => (
              <ContinueCard
                formatDuration={formatDuration}
                item={item}
              key={`${item.path}-${item.id}`}
              onClick={() => {
                play(item.id, item.path);
              }}
              />
            ))}
          </Rail>
        )}

        {folders.length > 0 && (
          <Rail title="Collections" eyebrow="Curated folders" icon={<Folder size={18} />}>
            {path && (
              <FolderCard
                name="Back"
                onClick={() => navigatePath(path.split("/").slice(0, -1).join("/"))}
                variant="back"
              />
            )}
            {folders.map((item) => (
              <FolderCard
                key={item.name}
                name={item.name}
                onClick={() => navigatePath(path ? path + "/" + item.name : item.name)}
                onDelete={role === "admin" && !isPublicDemo ? () => deleteFolder(item.name) : null}
              />
            ))}
          </Rail>
        )}

        <Rail title={path ? path : "All Titles"} eyebrow={`${videos.length} available`} icon={<Film size={18} />}>
          {videos.map((item) => (
            <VideoCard
              formatDuration={formatDuration}
              item={item}
              key={item.id}
              onDelete={role === "admin" && !isPublicDemo ? () => deleteVideo(item.id) : null}
              onPlay={() => play(item.id)}
            />
          ))}
          {videos.length === 0 && (
            <EmptyState role={isPublicDemo ? "demo" : role} />
          )}
        </Rail>
      </div>

      {uploads.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 w-[calc(100vw-32px)] max-w-sm space-y-3 sm:bottom-6 sm:right-6">
          {uploads.slice(-4).map((u) => (
            <UploadToast key={u.id} onDismiss={() => dismissUpload(u.id)} upload={u} />
          ))}
        </div>
      )}

      {videoUrl && (
        <div className="fixed inset-0 z-[60] bg-black/92 p-3 backdrop-blur-xl sm:p-6">
          <button
            onClick={() => {
              closePlayer("replace");
            }}
            className="absolute right-4 top-4 z-10 grid size-11 place-items-center rounded-full bg-white/12 text-white backdrop-blur transition hover:bg-red-600 sm:right-8 sm:top-8"
            title="Close player"
          >
            <X size={22} />
          </button>
          <div className="flex h-full items-center justify-center">
            <video
              key={videoUrl}
              ref={videoRef}
              autoPlay
              controls
              crossOrigin="anonymous"
              playsInline
              preload="auto"
              className="max-h-full w-full max-w-6xl rounded-2xl bg-black shadow-2xl shadow-black"
            >
              <track
                src={`${API}/subtitles/${currentVideoId}?path=${encodeURIComponent(currentVideoPath)}`}
                kind="subtitles"
                srcLang="en"
                label="English"
                default
              />
            </video>
          </div>
        </div>
      )}
    </main>
  );
}

function ShowcasePage({ onAdminLogin, onDemo }) {
  const pipelineSteps = [
    {
      id: "upload",
      title: "Admin Upload",
      icon: <Upload size={24} />,
      detail: "Role-gated uploads accept video files, validate media type, and stage raw assets in persistent storage.",
      proof: "FastAPI multipart handling, admin-only JWT checks, Docker volume storage"
    },
    {
      id: "process",
      title: "Media Processing",
      icon: <Cpu size={24} />,
      detail: "FFmpeg compresses uploads, extracts thumbnails, and turns each title into an HLS-ready streaming package.",
      proof: "Background processing, ffprobe duration reads, thumbnail generation"
    },
    {
      id: "subtitles",
      title: "Subtitle Layer",
      icon: <Captions size={24} />,
      detail: "Whisper generates captions so the player can show a more complete streaming experience from a plain upload.",
      proof: "WebVTT track serving with cross-origin playback support"
    },
    {
      id: "secure",
      title: "Signed Delivery",
      icon: <KeyRound size={24} />,
      detail: "The player never receives open storage paths. It gets expiring signed URLs for playlists, keys, and segments.",
      proof: "Signed HLS URLs, signature verification, path sanitization"
    },
    {
      id: "watch",
      title: "Viewer State",
      icon: <Clock3 size={24} />,
      detail: "Authenticated users get resume playback and continue-watching rails without exposing that behavior in public demo mode.",
      proof: "SQLite watch history, route query params, read-only recruiter demo"
    }
  ];

  const [activeStep, setActiveStep] = useState(pipelineSteps[0]);

  const securityLayers = [
    { icon: <Shield size={22} />, title: "JWT roles", text: "Admin and viewer capabilities stay separate." },
    { icon: <Lock size={22} />, title: "Demo mode", text: "Public hosting can disable destructive media actions." },
    { icon: <KeyRound size={22} />, title: "Expiring media URLs", text: "HLS playlists and segments are signed before playback." },
    { icon: <GitBranch size={22} />, title: "Route hygiene", text: "Query params are sanitized for paths and video ids." }
  ];

  const architectureNodes = [
    { icon: <Film size={24} />, label: "React cinema UI", tone: "text-red-100" },
    { icon: <Server size={24} />, label: "FastAPI media API", tone: "text-sky-100" },
    { icon: <Database size={24} />, label: "SQLite metadata", tone: "text-emerald-100" },
    { icon: <Cpu size={24} />, label: "FFmpeg and Whisper", tone: "text-amber-100" }
  ];

  const recruiterProof = [
    {
      title: "Backend Engineering",
      built: "Upload validation, HLS generation, signed delivery, subtitles, progress APIs.",
      proves: "Can design service boundaries and build real media workflows."
    },
    {
      title: "Security Mindset",
      built: "JWT roles, demo-safe public endpoints, path checks, expiring media links.",
      proves: "Understands how to showcase software without exposing admin power."
    },
    {
      title: "Product Polish",
      built: "Responsive streaming UI, thumbnails, continue watching, public recruiter mode.",
      proves: "Can turn backend work into a clear, usable product experience."
    },
    {
      title: "Deployment Readiness",
      built: "Docker Compose, env-driven config, health checks, reverse-proxy notes.",
      proves: "Can package a full-stack app so another person can run it."
    }
  ];

  return (
    <main className="min-h-screen bg-[#050505] text-white">
      <header className="fixed inset-x-0 top-0 z-40 border-b border-white/8 bg-black/60 backdrop-blur-2xl">
        <div className="mx-auto flex max-w-[1760px] flex-col gap-3 px-4 py-3 sm:px-6 lg:h-18 lg:flex-row lg:items-center lg:justify-between lg:px-10">
          <button onClick={onDemo} className="flex min-w-0 items-center gap-3 text-left">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-600 shadow-lg shadow-red-950/35">
              <Clapperboard size={22} strokeWidth={2.4} />
            </div>
            <div className="min-w-0">
              <div className="text-lg font-semibold leading-none text-white sm:text-xl">CipherStream</div>
              <div className="mt-1 hidden text-xs uppercase tracking-[0.22em] text-white/38 sm:block">Engineering showcase</div>
            </div>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={onDemo}
              className="flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-bold text-black transition hover:bg-red-600 hover:text-white"
            >
              <Play size={16} fill="currentColor" />
              Live demo
            </button>
            <button
              onClick={onAdminLogin}
              className="flex h-10 items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-4 text-sm font-medium text-white/78 transition hover:bg-white/12"
            >
              <UserRound size={16} />
              Admin login
            </button>
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden px-4 pt-32 sm:px-6 lg:px-10">
        <div className="absolute inset-0 bg-[linear-gradient(120deg,#050505_0%,#21070a_36%,#06202a_68%,#050505_100%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_18%_16%,rgba(229,9,20,0.24),transparent_32%),radial-gradient(circle_at_82%_10%,rgba(56,189,248,0.18),transparent_28%)]" />
        <div className="relative mx-auto grid max-w-[1760px] gap-10 pb-16 lg:grid-cols-[minmax(0,1.05fr)_minmax(420px,0.95fr)] lg:items-end lg:pt-20">
          <div className="max-w-5xl">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.08] px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-white/70 backdrop-blur">
              <BarChart3 size={14} className="text-sky-200" />
              Recruiter readable case study
            </div>
            <h1 className="max-w-5xl text-5xl font-black leading-[0.98] text-white sm:text-7xl lg:text-8xl">
              CipherStream Engineering Showcase
            </h1>
            <p className="mt-6 max-w-3xl text-base leading-7 text-white/68 sm:text-xl sm:leading-8">
              A visual breakdown of the secure streaming pipeline, media processing system, and product decisions behind the app.
            </p>
          </div>

          <div className="grid gap-3 rounded-[28px] border border-white/10 bg-black/36 p-4 shadow-2xl shadow-black/40 backdrop-blur-2xl sm:grid-cols-2">
            {[
              ["HLS", "Signed playback"],
              ["FFmpeg", "Video pipeline"],
              ["Whisper", "Subtitles"],
              ["Docker", "Reproducible run"]
            ].map(([label, text]) => (
              <div key={label} className="rounded-2xl border border-white/10 bg-white/[0.055] p-4">
                <div className="text-2xl font-black text-white">{label}</div>
                <div className="mt-1 text-sm text-white/52">{text}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1760px] px-4 py-14 sm:px-6 lg:px-10">
        <SectionHeading
          eyebrow="Interactive Pipeline Map"
          title="One upload becomes a secure stream"
          text="Click each stage to see the work hidden behind the streaming UI."
        />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)]">
          <div className="grid gap-3 sm:grid-cols-5">
            {pipelineSteps.map((step, index) => (
              <button
                key={step.id}
                onClick={() => setActiveStep(step)}
                className={`relative min-h-[170px] rounded-2xl border p-4 text-left transition ${
                  activeStep.id === step.id
                    ? "border-red-400/45 bg-red-500/14 shadow-2xl shadow-red-950/25"
                    : "border-white/10 bg-white/[0.045] hover:border-white/22 hover:bg-white/[0.07]"
                }`}
              >
                <div className="mb-5 flex items-center justify-between">
                  <div className="grid size-11 place-items-center rounded-xl bg-white/10 text-white">{step.icon}</div>
                  <span className="text-xs font-bold text-white/36">0{index + 1}</span>
                </div>
                <h3 className="text-base font-bold text-white">{step.title}</h3>
                <div className="mt-2 h-1 rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-red-600" style={{ width: activeStep.id === step.id ? "100%" : "38%" }} />
                </div>
              </button>
            ))}
          </div>

          <div className="rounded-[26px] border border-white/10 bg-white/[0.055] p-6 shadow-2xl shadow-black/25">
            <div className="mb-5 grid size-14 place-items-center rounded-2xl bg-white text-black">{activeStep.icon}</div>
            <h3 className="text-2xl font-black text-white">{activeStep.title}</h3>
            <p className="mt-4 text-sm leading-6 text-white/62">{activeStep.detail}</p>
            <div className="mt-6 rounded-2xl border border-sky-200/16 bg-sky-200/10 p-4">
              <div className="text-xs font-bold uppercase tracking-[0.16em] text-sky-100/70">Evidence</div>
              <p className="mt-2 text-sm leading-6 text-sky-50/82">{activeStep.proof}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-white/8 bg-white/[0.025] px-4 py-14 sm:px-6 lg:px-10">
        <div className="mx-auto grid max-w-[1760px] gap-8 lg:grid-cols-[minmax(320px,0.75fr)_minmax(0,1.25fr)]">
          <div>
            <SectionHeading
              eyebrow="Security + Architecture Diagram"
              title="Private by default, demo-safe by design"
              text="The project separates public presentation from authenticated control surfaces."
            />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {securityLayers.map((layer) => (
                <div key={layer.title} className="rounded-2xl border border-white/10 bg-black/26 p-4">
                  <div className="flex items-center gap-3">
                    <div className="grid size-10 place-items-center rounded-xl bg-white/10 text-red-100">{layer.icon}</div>
                    <div className="font-bold text-white">{layer.title}</div>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-white/54">{layer.text}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-[30px] border border-white/10 bg-black/34 p-5 shadow-2xl shadow-black/35">
            <div className="grid gap-4 lg:grid-cols-4">
              {architectureNodes.map((node, index) => (
                <div key={node.label} className="relative rounded-2xl border border-white/10 bg-white/[0.055] p-5">
                  <div className={`grid size-12 place-items-center rounded-2xl bg-white/10 ${node.tone}`}>{node.icon}</div>
                  <div className="mt-8 text-lg font-black text-white">{node.label}</div>
                  <div className="mt-3 text-xs font-bold uppercase tracking-[0.16em] text-white/34">
                    Layer 0{index + 1}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-5 grid gap-4 rounded-2xl border border-white/10 bg-[#050505]/70 p-5 lg:grid-cols-3">
              <ArchitectureFlow label="Request" text="React asks FastAPI for a playable title." />
              <ArchitectureFlow label="Authorize" text="API verifies role or public demo scope." />
              <ArchitectureFlow label="Stream" text="The player receives signed HLS assets." />
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1760px] px-4 py-14 sm:px-6 lg:px-10">
        <SectionHeading
          eyebrow="What This Proves To Recruiters"
          title="The project translates into real engineering signals"
          text="Each product feature maps to a capability a hiring team can understand quickly."
        />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {recruiterProof.map((item) => (
            <div key={item.title} className="rounded-[24px] border border-white/10 bg-white/[0.045] p-5 shadow-xl shadow-black/20">
              <h3 className="text-xl font-black text-white">{item.title}</h3>
              <div className="mt-5 text-xs font-bold uppercase tracking-[0.16em] text-white/34">Built</div>
              <p className="mt-2 text-sm leading-6 text-white/58">{item.built}</p>
              <div className="mt-5 text-xs font-bold uppercase tracking-[0.16em] text-red-100/62">Proves</div>
              <p className="mt-2 text-sm leading-6 text-white/78">{item.proves}</p>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

function SectionHeading({ eyebrow, text, title }) {
  return (
    <div className="mb-7 max-w-3xl">
      <div className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-white/36">{eyebrow}</div>
      <h2 className="text-3xl font-black leading-tight text-white sm:text-5xl">{title}</h2>
      <p className="mt-4 text-sm leading-6 text-white/58 sm:text-base">{text}</p>
    </div>
  );
}

function ArchitectureFlow({ label, text }) {
  return (
    <div>
      <div className="text-xs font-bold uppercase tracking-[0.16em] text-sky-100/54">{label}</div>
      <p className="mt-2 text-sm leading-6 text-white/62">{text}</p>
    </div>
  );
}

function IconButton({ children, onClick, title }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className="grid size-10 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-white/80 transition hover:bg-white/12"
    >
      {children}
    </button>
  );
}

function NavPill({ active = false, icon, label, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`flex h-10 shrink-0 items-center gap-2 rounded-full px-4 transition ${
        active
          ? "bg-white text-black"
          : "border border-white/8 bg-white/[0.04] text-white/66 hover:bg-white/10 hover:text-white"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function RoleBadge({ role }) {
  const isAdmin = role === "admin";
  const isDemo = role === "demo";

  return (
    <div className="flex h-10 items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 text-xs font-semibold uppercase tracking-[0.12em] text-white/72">
      {isAdmin ? <Shield size={15} className="text-red-300" /> : <UserRound size={15} className="text-sky-200" />}
      {isAdmin ? "Admin" : isDemo ? "Demo" : "Guest"}
    </div>
  );
}

function AdminStudio({
  aiSuggestion,
  createFolder,
  fetchAiSuggestion,
  handleDragOver,
  handleDrop,
  newFolderName,
  path,
  selectedFiles,
  setAiSuggestion,
  setNewFolderName,
  setSelectedFiles,
  startUpload,
  wipeMediaLibrary
}) {
  return (
    <section className="mb-10 overflow-hidden rounded-[26px] border border-white/10 bg-white/[0.045] shadow-2xl shadow-black/30 backdrop-blur-2xl">
      <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          className="flex min-h-[190px] flex-col justify-center border-b border-white/10 px-5 py-7 sm:px-7 lg:border-b-0 lg:border-r"
        >
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-red-400/20 bg-red-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-red-100">
                <CloudUpload size={14} />
                Studio
              </div>
              <h2 className="text-2xl font-bold text-white sm:text-3xl">Drop new releases here</h2>
              <p className="mt-2 max-w-xl text-sm leading-6 text-white/54">
                Upload videos, generate HLS, subtitles, metadata, and make them available in your private library.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <input
                type="file"
                multiple
                id="fileUpload"
                className="hidden"
                onChange={(e) => setSelectedFiles([...e.target.files])}
              />
              <button
                onClick={() => document.getElementById("fileUpload").click()}
                className="flex h-11 items-center gap-2 rounded-full border border-white/10 bg-white/[0.08] px-4 text-sm font-semibold text-white transition hover:bg-white/14"
              >
                <Upload size={17} />
                Files
              </button>
              <button
                onClick={startUpload}
                disabled={selectedFiles.length === 0}
                className={`flex h-11 items-center gap-2 rounded-full px-4 text-sm font-bold transition ${
                  selectedFiles.length === 0
                    ? "bg-white/10 text-white/38"
                    : "bg-white text-black hover:bg-red-600 hover:text-white"
                }`}
              >
                <CloudUpload size={17} />
                Upload
              </button>
            </div>
          </div>
          <div className="mt-5 rounded-2xl border border-dashed border-white/14 bg-black/22 px-4 py-4 text-sm text-white/46">
            {selectedFiles.length > 0
              ? `${selectedFiles.length} file${selectedFiles.length === 1 ? "" : "s"} selected`
              : `Drop videos into ${path || "Home"}`}
          </div>
        </div>

        <div className="p-5 sm:p-7">
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-white">
            <FolderPlus size={18} className="text-sky-200" />
            Create collection
          </div>
          <div className="relative">
            <input
              type="text"
              placeholder="New folder"
              value={newFolderName}
              onChange={(e) => {
                const value = e.target.value;
                setNewFolderName(value);
                fetchAiSuggestion(value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Tab" && aiSuggestion) {
                  e.preventDefault();
                  setNewFolderName(aiSuggestion);
                  setAiSuggestion("");
                }

                if (e.key === "Enter") {
                  createFolder();
                }
              }}
              className="h-12 w-full rounded-xl border border-white/10 bg-black/26 px-4 pr-24 text-sm text-white outline-none transition placeholder:text-white/28 focus:border-sky-200/40"
            />
            <button
              onClick={createFolder}
              className="absolute right-1.5 top-1.5 flex h-9 items-center gap-1.5 rounded-lg bg-sky-200 px-3 text-xs font-bold text-black transition hover:bg-white"
            >
              <FolderPlus size={15} />
              Add
            </button>
          </div>

          {aiSuggestion && (
            <button
              onClick={() => {
                setNewFolderName(aiSuggestion);
                setAiSuggestion("");
              }}
              className="mt-3 flex w-full items-center gap-2 rounded-xl border border-sky-200/20 bg-sky-200/10 px-3 py-3 text-left text-sm text-sky-100 transition hover:bg-sky-200/16"
            >
              <Sparkles size={16} />
              Use suggestion: {aiSuggestion}
            </button>
          )}

          <div className="mt-5 border-t border-white/10 pt-5">
            <button
              onClick={wipeMediaLibrary}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-4 text-sm font-bold text-red-100 transition hover:bg-red-600 hover:text-white"
            >
              <Trash2 size={17} />
              Wipe media library
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

function Rail({ children, eyebrow, icon, title }) {
  return (
    <section className="mb-11">
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-white/38">
            {icon}
            {eyebrow}
          </div>
          <h2 className="text-2xl font-bold text-white sm:text-3xl">{title}</h2>
        </div>
      </div>
      <div className="cipher-app__scroller--hidden flex gap-4 overflow-x-auto pb-3 lg:grid lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
        {children}
      </div>
    </section>
  );
}

function PosterShell({ children, onClick }) {
  const handleKeyDown = (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onClick();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      className="group relative min-w-[172px] overflow-hidden rounded-2xl border border-white/10 bg-[#171719] text-left shadow-xl shadow-black/25 transition duration-300 hover:-translate-y-1 hover:border-white/22 hover:shadow-2xl sm:min-w-[200px] lg:min-w-0"
    >
      {children}
    </div>
  );
}

function VideoCard({ formatDuration, item, onDelete, onPlay }) {
  const progress = item.duration && item.watched > 0 ? Math.min(100, (item.watched / item.duration) * 100) : 0;
  const actionLabel = getWatchActionLabel(item);

  return (
    <PosterShell onClick={onPlay}>
      <div className="relative aspect-[2/3] overflow-hidden bg-[linear-gradient(145deg,#2a2a2d,#120507_42%,#050505)] p-4">
        {item.thumbnail_url && (
          <img
            src={item.thumbnail_url}
            alt=""
            loading="lazy"
            className="absolute inset-0 size-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/36 to-black/12" />
        <div className="relative z-10 flex items-start justify-between">
          <div className="grid size-11 place-items-center rounded-xl bg-white/12 text-white">
            <Film size={24} />
          </div>
          <span className={`rounded-full border px-2 py-1 text-[10px] font-bold uppercase tracking-[0.1em] ${getStatusClass(item.status)}`}>
            {getStatusLabel(item.status)}
          </span>
        </div>
        <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black via-black/72 to-transparent p-4 pt-16">
          <h3 className="cipher-app__text--clamp-2 text-sm font-bold leading-5 text-white sm:text-base">{getTitle(item)}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-white/52">
            {item.year && <span>{item.year}</span>}
            {item.duration && <span>{formatDuration(item.duration)}</span>}
          </div>
          {item.genre?.length > 0 && (
            <div className="mt-2 cipher-app__text--clamp-1 text-xs text-white/38">{item.genre.join(", ")}</div>
          )}
          {progress > 0 && (
            <div className="mt-3 h-1 rounded-full bg-white/14">
              <div className="h-full rounded-full bg-red-600" style={{ width: `${progress}%` }} />
            </div>
          )}
        </div>
      </div>
      <div className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/30 group-hover:opacity-100">
        <div className="flex h-13 items-center gap-2 rounded-full bg-white px-4 text-sm font-bold text-black shadow-xl">
          <Play size={24} fill="currentColor" />
          {actionLabel}
        </div>
      </div>
      {onDelete && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="absolute bottom-3 right-3 z-10 grid size-9 place-items-center rounded-full bg-black/60 text-red-200 opacity-0 backdrop-blur transition hover:bg-red-600 hover:text-white group-hover:opacity-100"
          title="Delete title"
        >
          <Trash2 size={16} />
        </button>
      )}
    </PosterShell>
  );
}

function ContinueCard({ formatDuration, item, onClick }) {
  const progress = item.duration ? Math.min(100, (item.watched / item.duration) * 100) : 0;

  return (
    <button
      onClick={onClick}
      className="group min-w-[260px] overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045] text-left shadow-xl shadow-black/20 transition hover:-translate-y-1 hover:border-white/22 sm:min-w-[330px] lg:min-w-0"
    >
      <div className="relative aspect-video overflow-hidden bg-[linear-gradient(135deg,#232326,#3b080d_45%,#05202a)] p-4">
        {item.thumbnail_url && (
          <img
            src={item.thumbnail_url}
            alt=""
            loading="lazy"
            className="absolute inset-0 size-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/24 to-transparent" />
        <div className="relative z-10 flex h-full items-end justify-between">
          <div className="grid size-12 place-items-center rounded-full bg-white text-black">
            <Play size={22} fill="currentColor" />
          </div>
          <span className="rounded-full bg-black/45 px-3 py-1 text-xs font-semibold text-white/82 backdrop-blur">
            {formatDuration(item.duration)}
          </span>
        </div>
      </div>
      <div className="p-4">
        <h3 className="cipher-app__text--clamp-1 text-base font-bold text-white">{item.name}</h3>
        <div className="mt-3 h-1 rounded-full bg-white/12">
          <div className="h-full rounded-full bg-red-600" style={{ width: `${progress}%` }} />
        </div>
      </div>
    </button>
  );
}

function FolderCard({ name, onClick, onDelete, variant }) {
  const handleKeyDown = (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onClick();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      className="group relative flex min-h-[160px] min-w-[190px] flex-col justify-between overflow-hidden rounded-2xl border border-white/10 bg-[linear-gradient(145deg,rgba(255,255,255,0.1),rgba(255,255,255,0.035))] p-4 text-left shadow-xl shadow-black/20 transition hover:-translate-y-1 hover:border-white/22 lg:min-w-0"
    >
      <div className="grid size-12 place-items-center rounded-2xl bg-white/12 text-white">
        {variant === "back" ? <ArrowLeft size={25} /> : <Folder size={25} />}
      </div>
      <div>
        <div className="text-xs uppercase tracking-[0.16em] text-white/38">Collection</div>
        <h3 className="mt-1 cipher-app__text--clamp-1 text-lg font-bold text-white">{name}</h3>
      </div>
      {onDelete && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-black/50 text-red-200 opacity-0 backdrop-blur transition hover:bg-red-600 hover:text-white group-hover:opacity-100"
          title="Delete folder"
        >
          <Trash2 size={16} />
        </button>
      )}
    </div>
  );
}

function UploadToast({ onDismiss, upload }) {
  const label = upload.status === "done"
    ? "Ready"
    : upload.status === "error"
      ? "Failed"
      : upload.status === "duplicate"
        ? "Already exists"
        : `${upload.progress}%`;

  return (
    <div className="rounded-2xl border border-white/10 bg-[#151517]/92 p-4 shadow-2xl shadow-black/40 backdrop-blur-2xl">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="cipher-app__text--clamp-1 text-sm font-semibold text-white">{upload.name}</div>
          <div className="mt-1 text-xs text-white/46">{label}</div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {upload.status === "done" ? (
            <CheckCircle2 size={21} className="text-emerald-300" />
          ) : (
            <CloudUpload size={21} className="text-white/52" />
          )}
          <button
            onClick={onDismiss}
            className="grid size-8 place-items-center rounded-full bg-white/8 text-white/62 transition hover:bg-white/14 hover:text-white"
            title="Clear notification"
          >
            <X size={16} />
          </button>
        </div>
      </div>
      <div className="mt-3 h-1.5 rounded-full bg-white/12">
        <div
          className={`h-full rounded-full ${upload.status === "error" ? "bg-red-500" : "bg-red-600"}`}
          style={{ width: `${upload.status === "done" ? 100 : upload.progress}%` }}
        />
      </div>
    </div>
  );
}

function EmptyState({ role }) {
  return (
    <div className="min-w-[280px] rounded-2xl border border-dashed border-white/14 bg-white/[0.035] p-8 text-left lg:col-span-2">
      <div className="grid size-12 place-items-center rounded-2xl bg-white/10 text-white">
        <Film size={25} />
      </div>
      <h3 className="mt-5 text-xl font-bold text-white">No titles here yet</h3>
      <p className="mt-2 text-sm leading-6 text-white/52">
        {role === "admin"
          ? "Upload a video or create a collection to start building this section."
          : "This collection is empty right now."}
      </p>
    </div>
  );
}
