import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { RefreshCw, ExternalLink, Calendar, MapPin, AlertCircle, XCircle, Search, X } from 'lucide-react';
import type { SignedUpActivity } from '../shared/types.ts';

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  applied: { label: '已申请/待审核', cls: 'bg-sky-100 text-sky-700' },
  accepted: { label: '已录取', cls: 'bg-emerald-100 text-emerald-700' },
  not_accepted: { label: '未录取', cls: 'bg-slate-100 text-slate-600' },
  participated: { label: '已参加', cls: 'bg-emerald-100 text-emerald-800' },
  not_participated: { label: '未参加', cls: 'bg-amber-100 text-amber-800' },
  cancelled: { label: '已取消', cls: 'bg-slate-100 text-slate-500' },
};

export function MySignUps() {
  const [items, setItems] = useState<SignedUpActivity[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [cancelingId, setCancelingId] = useState<number | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await window.jwq.activity.signedUpList({
        page: 1,
        perPage: 50,
        status: statusFilter,
        query: query || undefined,
      });
      if (res.ok && res.data) {
        setItems(res.data.items);
      } else {
        setError(res.error || '加载我的报名记录失败');
      }
    } finally {
      setLoading(false);
    }
  }, [statusFilter, query]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    setQuery(searchInput.trim());
  };

  const handleCancel = async (item: SignedUpActivity) => {
    const confirmed = window.confirm(`确定要取消报名「${item.name}」吗？`);
    if (!confirmed) return;
    const targetId = item.signUpId ?? item.id;
    setCancelingId(targetId);
    setError('');
    try {
      const res = await window.jwq.activity.cancelSignUp(targetId);
      if (!res.ok) {
        setError(res.error || '取消报名失败');
      } else {
        await loadList();
      }
    } finally {
      setCancelingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 bg-white border border-slate-200 p-1 rounded-xl text-xs font-medium">
          {[
            { key: 'all', label: '全部' },
            { key: 'applied', label: '已申请' },
            { key: 'accepted', label: '已录取' },
            { key: 'not_accepted', label: '未录取' },
            { key: 'participated', label: '已参加' },
            { key: 'not_participated', label: '未参加' },
            { key: 'cancelled', label: '已取消' },
          ].map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setStatusFilter(s.key)}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                statusFilter === s.key
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <form onSubmit={handleSearch} className="flex items-center gap-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchInput(val);
                  if (val === '' && query !== '') setQuery('');
                }}
                placeholder="搜索已报名活动..."
                className="w-44 rounded-xl border border-slate-200 bg-white pl-8 pr-6 py-1.5 text-xs outline-none focus:border-rose-500"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setQuery('');
                  }}
                  title="清空"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer"
            >
              搜索
            </button>
          </form>

          <button
            type="button"
            onClick={() => void loadList()}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新记录
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="py-16 text-center text-slate-400 text-sm">
          <RefreshCw className="w-5 h-5 mx-auto mb-2 animate-spin text-rose-500" />
          正在加载报名记录...
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 py-16 text-center text-slate-400 text-sm">
          暂无报名记录
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const st = STATUS_LABELS[item.status] ?? {
              label: item.status,
              cls: 'bg-slate-100 text-slate-700',
            };
            const canCancel =
              item.cancelAllowed && (item.status === 'applied' || item.status === 'accepted');
            const targetId = item.signUpId ?? item.id;

            return (
              <div
                key={`${item.id}-${item.signUpId ?? ''}`}
                className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${st.cls}`}>
                      {st.label}
                    </span>
                    <h3 className="text-sm font-semibold text-slate-900 truncate">{item.name}</h3>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                    {item.startTime && (
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {item.startTime}
                      </span>
                    )}
                    {item.address && (
                      <span className="flex items-center gap-1 truncate">
                        <MapPin className="w-3.5 h-3.5" />
                        {item.address}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void window.jwq.shell.openExternal(item.officialDetailUrl)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    详情
                  </button>
                  {canCancel && (
                    <button
                      type="button"
                      disabled={cancelingId === targetId}
                      onClick={() => void handleCancel(item)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 text-xs text-rose-700 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      取消报名
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
