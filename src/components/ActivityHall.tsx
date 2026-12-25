import { useEffect, useState, useCallback, type FormEvent } from 'react';
import {
  Search,
  RefreshCw,
  Calendar,
  MapPin,
  Users,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  PlusCircle,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import type {
  ActivityCategory,
  ActivitySummary,
  SignUpTask,
} from '../shared/types.ts';
import { ActivityDetailModal } from './ActivityDetailModal.tsx';

export function ActivityHall({
  onTaskCreated,
  existingTasks,
}: {
  onTaskCreated: () => void;
  existingTasks: SignUpTask[];
}) {
  const [categories, setCategories] = useState<ActivityCategory[]>([]);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'upcoming'>('all');
  const [sortBy, setSortBy] = useState<'time_desc' | 'time_signup' | 'quota'>('time_desc');
  const [canApplyWithQuota, setCanApplyWithQuota] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const perPage = 9;

  const [items, setItems] = useState<ActivitySummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [selectedActivityId, setSelectedActivityId] = useState<number | null>(null);

  useEffect(() => {
    void window.jwq.activity.categories().then((res) => {
      if (res.ok && res.data) setCategories(res.data);
    });
  }, []);

  const fetchList = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await window.jwq.activity.list({
        page,
        perPage,
        categoryId,
        statusFilter,
        keyword,
        sortBy,
        canApplyWithQuota,
      });
      if (res.ok && res.data) {
        setItems(res.data.items);
        setTotal(res.data.total);
      } else {
        setError(res.error || '加载活动列表失败');
      }
    } finally {
      setLoading(false);
    }
  }, [page, perPage, categoryId, statusFilter, keyword, sortBy, canApplyWithQuota]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
    setKeyword(searchInput.trim());
  };

  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const taskByActivityId = new Map(existingTasks.map((t) => [t.activityId, t]));

  return (
    <div className="space-y-5">
      {/* Filter Panel */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Status tabs */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-medium">
            {[
              { key: 'all', label: '全部活动' },
              { key: 'open', label: '报名中' },
              { key: 'upcoming', label: '即将开始' },
            ].map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => {
                  setStatusFilter(s.key as 'all' | 'open' | 'upcoming');
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  statusFilter === s.key
                    ? 'bg-white text-rose-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleSearch} className="flex items-center gap-1.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchInput(val);
                    if (val === '' && keyword !== '') {
                      setKeyword('');
                      setPage(1);
                    }
                  }}
                  placeholder="搜索名称、地点、主办方..."
                  className="w-56 rounded-xl border border-slate-200 pl-9 pr-7 py-1.5 text-xs outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setKeyword('');
                      setPage(1);
                    }}
                    title="清空搜索"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer"
              >
                搜索
              </button>
            </form>

            <label className="flex items-center gap-1.5 text-xs text-slate-700 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={canApplyWithQuota || sortBy === 'quota'}
                disabled={sortBy === 'quota'}
                onChange={(e) => {
                  setCanApplyWithQuota(e.target.checked);
                  setPage(1);
                }}
                className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              仅有剩余名额
            </label>

            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as 'time_desc' | 'time_signup' | 'quota');
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-rose-500"
            >
              <option value="time_desc">按发布时间</option>
              <option value="time_signup">按报名时间</option>
              <option value="quota">按剩余名额</option>
            </select>

            <button
              type="button"
              onClick={() => void fetchList()}
              disabled={loading}
              className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              title="刷新活动列表"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Categories */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setCategoryId(null);
              setPage(1);
            }}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
              categoryId === null
                ? 'bg-rose-600 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            全部分类
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setCategoryId(cat.id);
                setPage(1);
              }}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                categoryId === cat.id
                  ? 'bg-rose-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Activity Grid */}
      {loading && items.length === 0 ? (
        <div className="py-20 text-center text-slate-400 text-sm">
          <RefreshCw className="w-6 h-6 mx-auto mb-2 animate-spin text-rose-500" />
          正在加载第二课堂活动...
        </div>
      ) : items.length === 0 ? (
        <div className="py-20 text-center text-slate-400 text-sm bg-white rounded-2xl border border-slate-200">
          暂无符合条件的活动
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {items.map((act) => {
            const existing = taskByActivityId.get(act.id);
            const isFull = act.personNum > 0 && act.signedUpNum >= act.personNum;
            const pct = act.personNum > 0 ? Math.min(100, Math.round((act.signedUpNum / act.personNum) * 100)) : 0;

            return (
              <div
                key={act.id}
                className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between hover:border-rose-300 hover:shadow-md hover:shadow-slate-200/60 transition-all"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 line-clamp-2 leading-snug">
                      {act.name}
                    </h3>
                    {act.isExternal ? (
                      <span className="shrink-0 text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        外链报名
                      </span>
                    ) : isFull ? (
                      <span className="shrink-0 text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                        名额已满
                      </span>
                    ) : (
                      <span className="shrink-0 text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                        可报名
                      </span>
                    )}
                  </div>

                  {act.method && (
                    <div className="text-[11px] text-rose-700 bg-rose-50 inline-block px-2 py-0.5 rounded-md font-medium">
                      {act.method}
                    </div>
                  )}

                  <div className="space-y-1.5 text-xs text-slate-600">
                    {act.sponsor && (
                      <div className="flex items-center gap-1.5 truncate">
                        <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{act.sponsor}</span>
                      </div>
                    )}
                    {act.address && (
                      <div className="flex items-center gap-1.5 truncate">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{act.address}</span>
                      </div>
                    )}
                    {act.registrationTime && (
                      <div className="flex items-start gap-1.5 text-[11px] text-slate-500">
                        <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                        <span>
                          报名：{act.registrationTime[0]} ~ {act.registrationTime[1]}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Quota bar */}
                  {!act.isExternal && act.personNum > 0 && (
                    <div className="pt-1">
                      <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                        <span>报名进度</span>
                        <span className={isFull ? 'text-amber-700 font-medium' : 'text-slate-700 font-medium'}>
                          {act.signedUpNum} / {act.personNum} 人
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            isFull ? 'bg-amber-500' : 'bg-rose-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer buttons */}
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void window.jwq.shell.openExternal(
                        `https://activity.sjtu.edu.cn/activity/detail/${encodeURIComponent(btoa(`"${act.id}"`))}?activity_path=/dekt`,
                      )
                    }
                    className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    原网页
                  </button>

                  {act.isExternal ? (
                    <button
                      type="button"
                      onClick={() => setSelectedActivityId(act.id)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      查看详情
                    </button>
                  ) : existing ? (
                    <button
                      type="button"
                      onClick={() => setSelectedActivityId(act.id)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      已在队列
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSelectedActivityId(act.id)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-medium text-white cursor-pointer"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      {isFull ? '捡漏监控' : '配置报名'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {total > perPage && (
        <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
          <span>
            共 {total} 条活动，当前第 {page} / {totalPages} 页
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              上一页
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              下一页
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {selectedActivityId !== null && (
        <ActivityDetailModal
          activityId={selectedActivityId}
          onClose={() => setSelectedActivityId(null)}
          onCreated={() => {
            setSelectedActivityId(null);
            onTaskCreated();
          }}
        />
      )}
    </div>
  );
}
