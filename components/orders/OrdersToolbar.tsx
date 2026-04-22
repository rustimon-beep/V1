"use client";

import type { SortDirection, SortField } from "../../lib/orders/types";

type OrdersToolbarProps = {
  stats: {
    total: number;
    inProgress: number;
    delivered: number;
    overdue: number;
  };
  search: string;
  setSearch: (value: string) => void;
  orderTypeFilter: string;
  setOrderTypeFilter: (value: string) => void;
  statusFilter: string;
  setStatusFilter: (value: string) => void;
  sortField: SortField;
  sortDirection: SortDirection;
  setSortField: (value: SortField) => void;
  setSortDirection: (value: SortDirection) => void;
};

export function OrdersToolbar({
  stats,
  search,
  setSearch,
  orderTypeFilter,
  setOrderTypeFilter,
  statusFilter,
  setStatusFilter,
  sortField,
  sortDirection,
  setSortField,
  setSortDirection,
}: OrdersToolbarProps) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        <StatCard
          title="Всего заказов"
          value={stats.total}
          accent="bg-slate-500"
          ring="ring-slate-200"
        />
        <StatCard
          title="В работе"
          value={stats.inProgress}
          accent="bg-amber-500"
          ring="ring-amber-100"
        />
        <StatCard
          title="Поставлено"
          value={stats.delivered}
          accent="bg-emerald-500"
          ring="ring-emerald-100"
        />
        <StatCard
          title="Просрочено"
          value={stats.overdue}
          accent="bg-rose-500"
          ring="ring-rose-100"
        />
      </div>

      <div className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-[0_10px_28px_rgba(15,23,42,0.06)] md:p-6">
        <div className="flex flex-col gap-5">
          <div>
            <div className="text-[28px] font-semibold tracking-tight text-slate-900">
              Поиск и фильтрация
            </div>
            <p className="mt-1 text-sm text-slate-500">
              Найди нужный заказ или отфильтруй список по типу и статусу.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(320px,1.4fr)_220px_220px_220px]">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по заказу, артикулу, замене, наименованию"
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-400 focus:bg-white"
            />

            <select
              value={orderTypeFilter}
              onChange={(e) => setOrderTypeFilter(e.target.value)}
              className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
            >
              <option value="all">Все типы</option>
              <option value="Стандартный">Стандартный</option>
              <option value="Срочный">Срочный</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
            >
              <option value="all">Все статусы</option>
              <option value="Новый">Новый</option>
              <option value="В работе">В работе</option>
              <option value="В пути">В пути</option>
              <option value="Поставлен">Поставлен</option>
              <option value="Отменен">Отменен</option>
              <option value="Частично поставлен">Частично поставлен</option>
              <option value="Частично отменен">Частично отменен</option>
            </select>

            <select
              value={`${sortField}:${sortDirection}`}
              onChange={(e) => {
                const [field, direction] = e.target.value.split(":") as [
                  SortField,
                  SortDirection
                ];
                setSortField(field);
                setSortDirection(direction);
              }}
              className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
            >
              <option value="id:desc">Сначала новые</option>
              <option value="id:asc">Сначала старые</option>
              <option value="order_date:asc">Дата заказа ↑</option>
              <option value="order_date:desc">Дата заказа ↓</option>
              <option value="order_type:asc">Тип А-Я</option>
              <option value="order_type:desc">Тип Я-А</option>
              <option value="status:asc">Статус А-Я</option>
              <option value="status:desc">Статус Я-А</option>
              <option value="client_order:asc">№ заказа А-Я</option>
              <option value="client_order:desc">№ заказа Я-А</option>
              <option value="progress:desc">Больше поставлено</option>
              <option value="progress:asc">Меньше поставлено</option>
              <option value="updated_at:desc">Свежее изменение</option>
              <option value="updated_at:asc">Старое изменение</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  title,
  value,
  accent,
  ring,
}: {
  title: string;
  value: number;
  accent: string;
  ring: string;
}) {
  return (
    <div
      className={`rounded-[28px] bg-white p-5 shadow-[0_10px_28px_rgba(15,23,42,0.06)] ring-1 ${ring}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="text-sm font-medium text-slate-500">{title}</div>
        <div className={`mt-1 h-3 w-3 rounded-full ${accent}`} />
      </div>

      <div className="mt-4 text-5xl font-semibold tracking-tight text-slate-900">
        {value}
      </div>

      <div className="mt-3 h-1.5 w-16 rounded-full bg-slate-100">
        <div className={`h-1.5 w-8 rounded-full ${accent}`} />
      </div>
    </div>
  );
}