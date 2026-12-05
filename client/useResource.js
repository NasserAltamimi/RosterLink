import { useEffect, useState } from 'react';
import { api } from './api.js';

export default function useResource(path, refreshMs = 0) {
  const [state, setState] = useState({ loading: true, data: null, error: null, path });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setState({ loading: true, data: null, error: null, path });
    let request = 0;
    function load() {
      const generation = ++request;
      api(path).then(data => { if (active && request === generation) setState({ data, loading: false, error: null, path }); }, error => { if (active && request === generation) setState({ data: null, loading: false, error, path }); });
    }
    load();
    const refresh = () => { if (!document.hidden) load(); };
    if (refreshMs) window.addEventListener('focus', refresh);
    const timer = refreshMs && setInterval(refresh, refreshMs);
    return () => { active = false; if (refreshMs) { clearInterval(timer); window.removeEventListener('focus', refresh); } };
  }, [path, revision, refreshMs]);
  return { ...(state.path === path ? state : { loading: true, data: null, error: null }), reload: () => setRevision(value => value + 1) };
}
