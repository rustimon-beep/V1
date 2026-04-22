"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "../../../lib/supabase";
import { LoginForm } from "../../../components/orders/LoginForm";
import { AppDialog } from "../../../components/ui/AppDialog";
import { ToastViewport, type ToastItem } from "../../../components/ui/ToastViewport";
import { AppLogo } from "../../../components/ui/AppLogo";
import { ORDER_TYPE_OPTIONS, STATUS_OPTIONS } from "../../../lib/orders/constants";
import type {
  ItemForm,
  OrderItem,
  OrderWithItems,
  UserProfile,
} from "../../../lib/orders/types";
import {
  appendCommentEntries,
  buildCommentEntry,
  formatDate,
  formatDateTimeForDb,
  formatDateTimeForView,
  getOrderDeliveredDate,
  getOrderPlannedDate,
  getOrderProgress,
  getOrderStatus,
  getTodayDate,
  hasComment,
  hasReplacementInOrder,
  isItemOverdue,
  mergeComments,
  orderTypeClasses,
  parseComments,
  statusClasses,
  statusSelectClasses,
} from "../../../lib/orders/utils";

type ConfirmDialogState = {
  open: boolean;
  title: string;
  description?: string;
  confirmText: string;
  variant?: "default" | "danger";
};

type PromptDialogState = {
  open: boolean;
  title: string;
  description?: string;
  confirmText: string;
  inputLabel?: string;
  inputPlaceholder?: string;
  value: string;
};

const EMPTY_ITEM: ItemForm = {
  article: "",
  hasReplacement: false,
  replacementArticle: "",
  name: "",
  quantity: "",
  plannedDate: "",
  status: "Новый",
  deliveredDate: "",
  canceledDate: "",
};

export default function OrderDetailsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();

  const orderId = Number(params?.id);

  const [order, setOrder] = useState<OrderWithItems | null>(null);
  const [loading, setLoading] = useState(true);
  const [authLoading, setAuthLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  const [user, setUser] = useState<UserProfile | null>(null);

  const [form, setForm] = useState({
    clientOrder: "",
    orderDate: "",
    orderType: "Стандартный",
    comment: "",
    newComment: "",
    bulkPlannedDate: "",
    bulkStatus: "Новый",
    items: [{ ...EMPTY_ITEM }] as ItemForm[],
  });

  const [loginForm, setLoginForm] = useState({
    login: "",
    password: "",
  });
  const [loginError, setLoginError] = useState("");

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(1);

  const confirmResolverRef = useRef<((value: boolean) => void) | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>({
    open: false,
    title: "",
    description: "",
    confirmText: "Подтвердить",
    variant: "default",
  });

  const promptResolverRef = useRef<((value: string | null) => void) | null>(null);
  const [promptDialog, setPromptDialog] = useState<PromptDialogState>({
    open: false,
    title: "",
    description: "",
    confirmText: "Сохранить",
    inputLabel: "",
    inputPlaceholder: "",
    value: "",
  });

  const parsedComments = useMemo(() => parseComments(form.comment), [form.comment]);

  const canEditOrderTextFields = user?.role === "admin";
  const canEditItemMainFields = user?.role === "admin";
  const canEditItemStatusFields =
    user?.role === "admin" || user?.role === "supplier";
  const canComment = !!user && user.role !== "viewer";

  const viewItems: OrderItem[] = useMemo(
    () =>
      form.items.map((item, index) => ({
        id: item.id || -(index + 1),
        order_id: orderId || 0,
        article: item.article || null,
        replacement_article: item.hasReplacement
          ? item.replacementArticle || null
          : null,
        name: item.name || null,
        quantity: item.quantity || null,
        planned_date: item.plannedDate || null,
        status: item.status || "Новый",
        delivered_date: item.deliveredDate || null,
        canceled_date: item.canceledDate || null,
      })),
    [form.items, orderId]
  );

  const orderStatus = getOrderStatus(viewItems);
  const progress = getOrderProgress(viewItems);
  const plannedDate = getOrderPlannedDate(viewItems);
  const fullDeliveredDate = getOrderDeliveredDate(viewItems);

  const showToast = useCallback(
    (
      title: string,
      options?: { description?: string; variant?: "success" | "error" | "info" }
    ) => {
      const id = toastIdRef.current++;
      setToasts((prev) => [
        ...prev,
        {
          id,
          title,
          description: options?.description,
          variant: options?.variant || "info",
        },
      ]);

      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 3200);
    },
    []
  );

  const requestConfirmation = (params: {
    title: string;
    description?: string;
    confirmText?: string;
    variant?: "default" | "danger";
  }) => {
    setConfirmDialog({
      open: true,
      title: params.title,
      description: params.description,
      confirmText: params.confirmText || "Подтвердить",
      variant: params.variant || "default",
    });

    return new Promise<boolean>((resolve) => {
      confirmResolverRef.current = resolve;
    });
  };

  const closeConfirmDialog = (result: boolean) => {
    setConfirmDialog((prev) => ({ ...prev, open: false }));
    confirmResolverRef.current?.(result);
    confirmResolverRef.current = null;
  };

  const requestPrompt = (params: {
    title: string;
    description?: string;
    confirmText?: string;
    inputLabel?: string;
    inputPlaceholder?: string;
  }) => {
    setPromptDialog({
      open: true,
      title: params.title,
      description: params.description,
      confirmText: params.confirmText || "Сохранить",
      inputLabel: params.inputLabel || "",
      inputPlaceholder: params.inputPlaceholder || "",
      value: "",
    });

    return new Promise<string | null>((resolve) => {
      promptResolverRef.current = resolve;
    });
  };

  const closePromptDialog = (result: string | null) => {
    setPromptDialog((prev) => ({ ...prev, open: false, value: "" }));
    promptResolverRef.current?.(result);
    promptResolverRef.current = null;
  };

  const fetchProfile = async (userId: string): Promise<UserProfile | null> => {
    const cacheKey = `profile-${userId}`;

    try {
      const cached =
        typeof window !== "undefined" ? window.localStorage.getItem(cacheKey) : null;

      if (cached) {
        const parsed = JSON.parse(cached) as UserProfile;

        setTimeout(async () => {
          const { data, error } = await supabase
            .from("profiles")
            .select("id, email, full_name, role")
            .eq("id", userId)
            .single();

          if (!error && data && typeof window !== "undefined") {
            const freshProfile: UserProfile = {
              id: data.id,
              email: data.email,
              role: data.role,
              name: data.full_name,
            };
            window.localStorage.setItem(cacheKey, JSON.stringify(freshProfile));
          }
        }, 0);

        return parsed;
      }
    } catch (e) {
      console.error("Ошибка чтения кэша профиля:", e);
    }

    const { data, error } = await supabase
      .from("profiles")
      .select("id, email, full_name, role")
      .eq("id", userId)
      .single();

    if (error || !data) {
      console.error("Ошибка профиля:", error);
      return null;
    }

    const profile: UserProfile = {
      id: data.id,
      email: data.email,
      role: data.role,
      name: data.full_name,
    };

    try {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(cacheKey, JSON.stringify(profile));
      }
    } catch (e) {
      console.error("Ошибка записи кэша профиля:", e);
    }

    return profile;
  };

  const loadOrder = useCallback(async () => {
    if (!orderId || Number.isNaN(orderId)) {
      setLoading(false);
      return;
    }

    setLoading(true);

    const { data, error } = await supabase
      .from("orders_v2")
      .select("*, order_items(*)")
      .eq("id", orderId)
      .single();

    if (error) {
      console.error("Ошибка загрузки заказа:", error);
      showToast("Ошибка загрузки заказа", {
        description: error.message,
        variant: "error",
      });
      setOrder(null);
      setLoading(false);
      return;
    }

    const loadedOrder = (data as OrderWithItems) || null;
    setOrder(loadedOrder);

    if (loadedOrder) {
      setForm({
        clientOrder: loadedOrder.client_order || "",
        orderDate: loadedOrder.order_date || "",
        orderType: loadedOrder.order_type || "Стандартный",
        comment: loadedOrder.comment || "",
        newComment: "",
        bulkPlannedDate: "",
        bulkStatus: "Новый",
        items:
          loadedOrder.order_items?.map((item) => ({
            id: item.id,
            article: item.article || "",
            hasReplacement: !!item.replacement_article,
            replacementArticle: item.replacement_article || "",
            name: item.name || "",
            quantity: item.quantity || "",
            plannedDate: item.planned_date || "",
            status: item.status || "Новый",
            deliveredDate: item.delivered_date || "",
            canceledDate: item.canceled_date || "",
          })) || [{ ...EMPTY_ITEM }],
      });
    }

    setLoading(false);
  }, [orderId, showToast]);

  useEffect(() => {
    let mounted = true;

    const initAuth = async () => {
      setAuthLoading(true);

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!mounted) return;

      if (!session?.user) {
        setUser(null);
        setAuthLoading(false);
        return;
      }

      setAuthLoading(false);
      setProfileLoading(true);

      const profile = await fetchProfile(session.user.id);

      if (!mounted) return;

      setUser(profile);
      setProfileLoading(false);
    };

    initAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!mounted) return;

      if (!session?.user) {
        setUser(null);
        setProfileLoading(false);
        return;
      }

      setProfileLoading(true);
      const profile = await fetchProfile(session.user.id);

      if (!mounted) return;

      setUser(profile);
      setProfileLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (user) {
      void loadOrder();
    } else {
      setOrder(null);
      setLoading(false);
    }
  }, [user, loadOrder]);

  const login = async () => {
    setLoginError("");

    const { error } = await supabase.auth.signInWithPassword({
      email: loginForm.login.trim(),
      password: loginForm.password.trim(),
    });

    if (error) {
      setLoginError("Неверный email или пароль");
      showToast("Не удалось войти", {
        description: "Проверь email и пароль.",
        variant: "error",
      });
      return;
    }

    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();

    if (!authUser) {
      setLoginError("Не удалось получить пользователя");
      showToast("Ошибка авторизации", {
        description: "Не удалось получить пользователя.",
        variant: "error",
      });
      return;
    }

    setProfileLoading(true);
    const profile = await fetchProfile(authUser.id);

    if (!profile) {
      setLoginError("Профиль пользователя не найден");
      await supabase.auth.signOut();
      setProfileLoading(false);
      showToast("Профиль не найден", {
        description: "Пользователь есть, но профиль не найден.",
        variant: "error",
      });
      return;
    }

    setUser(profile);
    setProfileLoading(false);
    setLoginError("");
    showToast("Вход выполнен", { variant: "success" });
  };

  const logout = async () => {
    if (user && typeof window !== "undefined") {
      window.localStorage.removeItem(`profile-${user.id}`);
    }

    await supabase.auth.signOut();
    setUser(null);
    setLoginForm({ login: "", password: "" });
    showToast("Вы вышли из системы", { variant: "info" });
  };

  const updateItemField = (
    index: number,
    field: keyof ItemForm,
    value: string | boolean
  ) => {
    void (async () => {
      if (field === "status" && value === "Отменен") {
        const currentItem = form.items[index];
        const currentStatus = currentItem?.status || "Новый";

        if (currentStatus !== "Отменен") {
          const reason = await requestPrompt({
            title: "Причина отмены",
            description: `Укажи причину отмены для позиции "${
              currentItem?.article || currentItem?.name || "без названия"
            }".`,
            confirmText: "Подтвердить отмену",
            inputLabel: "Причина",
            inputPlaceholder: "Например: поставщик снял с заказа",
          });

          if (!reason || !reason.trim()) {
            showToast("Отмена не выполнена", {
              description: "Для отмены поставки нужно указать причину.",
              variant: "error",
            });
            return;
          }

          const itemLabel =
            currentItem?.article || currentItem?.name || "без названия";

          setForm((prev) => {
            const updatedItems = [...prev.items];
            const current = updatedItems[index];

            const nextItem: ItemForm = {
              ...current,
              status: "Отменен",
              canceledDate: getTodayDate(),
              deliveredDate: "",
            };

            updatedItems[index] = nextItem;

            return {
              ...prev,
              comment: appendCommentEntries(prev.comment, [
                buildCommentEntry(
                  user?.name || "Система",
                  `Позиция ${itemLabel}: статус изменен на "Отменен". Причина: ${reason.trim()}`
                ),
              ]),
              items: updatedItems,
            };
          });

          showToast("Позиция отменена", { variant: "success" });
          return;
        }
      }

      setForm((prev) => {
        const updatedItems = [...prev.items];
        const current = updatedItems[index];

        const nextItem = {
          ...current,
          [field]: value,
        } as ItemForm;

        if (field === "status") {
          if (value === "Поставлен") {
            nextItem.deliveredDate = getTodayDate();
            nextItem.canceledDate = "";
          } else {
            nextItem.deliveredDate = "";
          }

          if (value === "Отменен") {
            nextItem.canceledDate = getTodayDate();
            nextItem.deliveredDate = "";
          } else if (value !== "Поставлен") {
            nextItem.canceledDate = "";
          }
        }

        if (field === "hasReplacement" && value === false) {
          nextItem.replacementArticle = "";
        }

        updatedItems[index] = nextItem;

        return { ...prev, items: updatedItems };
      });
    })();
  };

  const applyBulkPlannedDate = () => {
    if (!form.bulkPlannedDate) {
      showToast("Плановая дата не выбрана", {
        description: "Сначала выбери плановую дату.",
        variant: "error",
      });
      return;
    }

    setForm((prev) => ({
      ...prev,
      items: prev.items.map((item) => ({
        ...item,
        plannedDate: prev.bulkPlannedDate,
      })),
    }));

    showToast("Дата применена", {
      description: "Плановая дата установлена для всех позиций.",
      variant: "success",
    });
  };

  const applyBulkStatus = () => {
    if (!form.bulkStatus) {
      showToast("Статус не выбран", {
        description: "Сначала выбери статус.",
        variant: "error",
      });
      return;
    }

    if (form.bulkStatus === "Отменен") {
      void (async () => {
        const reason = await requestPrompt({
          title: "Причина отмены",
          description:
            "Укажи причину отмены для всех позиций, к которым будет применён статус.",
          confirmText: "Подтвердить отмену",
          inputLabel: "Причина",
          inputPlaceholder: "Например: поставщик снял с заказа",
        });

        if (!reason || !reason.trim()) {
          showToast("Отмена не выполнена", {
            description: "Для отмены поставки нужно указать причину.",
            variant: "error",
          });
          return;
        }

        setForm((prev) => {
          const updatedItems = prev.items.map((item) => ({
            ...item,
            status: "Отменен",
            deliveredDate: "",
            canceledDate: getTodayDate(),
          }));

          const commentEntries = prev.items.map((item) =>
            buildCommentEntry(
              user?.name || "Система",
              `Позиция ${item.article || item.name || "без названия"}: статус изменен на "Отменен". Причина: ${reason.trim()}`
            )
          );

          return {
            ...prev,
            comment: appendCommentEntries(prev.comment, commentEntries),
            items: updatedItems,
          };
        });

        showToast("Статус применён", {
          description: "Статус обновлён для всех позиций.",
          variant: "success",
        });
      })();

      return;
    }

    setForm((prev) => ({
      ...prev,
      items: prev.items.map((item) => ({
        ...item,
        status: prev.bulkStatus,
        deliveredDate: prev.bulkStatus === "Поставлен" ? getTodayDate() : "",
        canceledDate: "",
      })),
    }));

    showToast("Статус применён", {
      description: "Статус обновлён для всех позиций.",
      variant: "success",
    });
  };

  function getItemLabel(item: ItemForm) {
    return item.article || item.name || "без названия";
  }

  const saveOrder = async () => {
    if (!user || !order) return;
    if (saving) return;

    if (user.role === "viewer") {
      showToast("Действие недоступно", {
        description: "Наблюдатель не может редактировать заказы.",
        variant: "error",
      });
      return;
    }

    if (!form.clientOrder) {
      showToast("Не заполнен номер заказа", {
        description: "Укажи номер клиентского заказа.",
        variant: "error",
      });
      return;
    }

    setSaving(true);

    try {
      const validItems = form.items.filter(
        (item) =>
          item.article.trim() ||
          item.name.trim() ||
          item.quantity.trim() ||
          item.plannedDate.trim() ||
          item.deliveredDate.trim() ||
          item.canceledDate.trim() ||
          item.replacementArticle.trim()
      );

      if (validItems.length === 0) {
        showToast("Нет позиций", {
          description: "Добавь хотя бы одну позицию.",
          variant: "error",
        });
        return;
      }

      const existingItemsMap = new Map<number, OrderItem>(
        (order.order_items || []).map((item) => [item.id, item])
      );

      const autoCommentEntries: string[] = [];

      if ((order.client_order || "") !== form.clientOrder) {
        autoCommentEntries.push(
          buildCommentEntry(
            user.name,
            `Изменен номер клиентского заказа. Было: ${
              order.client_order || "—"
            }. Стало: ${form.clientOrder || "—"}`
          )
        );
      }

      if ((order.order_date || "") !== (form.orderDate || "")) {
        autoCommentEntries.push(
          buildCommentEntry(
            user.name,
            `Изменена дата заказа. Было: ${formatDate(
              order.order_date || null
            )}. Стало: ${formatDate(form.orderDate || null)}`
          )
        );
      }

      for (const item of validItems) {
        if (item.hasReplacement && !item.replacementArticle.trim()) {
          showToast("Не заполнена замена", {
            description: `Для позиции "${getItemLabel(
              item
            )}" отмечена замена, но не указан актуальный артикул.`,
            variant: "error",
          });
          return;
        }

        if (item.status === "Поставлен" && !item.deliveredDate) {
          showToast("Нет даты поставки", {
            description: `Для позиции "${getItemLabel(
              item
            )}" со статусом "Поставлен" должна быть дата поставки.`,
            variant: "error",
          });
          return;
        }

        if (item.status === "Отменен" && !item.canceledDate) {
          showToast("Нет даты отмены", {
            description: `Для позиции "${getItemLabel(
              item
            )}" со статусом "Отменен" должна быть дата отмены.`,
            variant: "error",
          });
          return;
        }

        if (!item.id) {
          showToast("Нельзя добавлять новые позиции", {
            description: "В уже созданный заказ нельзя добавлять новые позиции.",
            variant: "error",
          });
          return;
        }

        const oldItem = existingItemsMap.get(item.id);
        if (!oldItem) continue;

        const oldArticle = oldItem.article || "";
        const newArticle = item.article || "";
        if (oldArticle !== newArticle) {
          autoCommentEntries.push(
            buildCommentEntry(
              user.name,
              `Позиция ${getItemLabel(item)}: изменен артикул. Было: ${
                oldArticle || "—"
              }. Стало: ${newArticle || "—"}`
            )
          );
        }

        const oldName = oldItem.name || "";
        const newName = item.name || "";
        if (oldName !== newName) {
          autoCommentEntries.push(
            buildCommentEntry(
              user.name,
              `Позиция ${getItemLabel(item)}: изменено наименование. Было: ${
                oldName || "—"
              }. Стало: ${newName || "—"}`
            )
          );
        }

        const oldQty = oldItem.quantity || "";
        const newQty = item.quantity || "";
        if (oldQty !== newQty) {
          autoCommentEntries.push(
            buildCommentEntry(
              user.name,
              `Позиция ${getItemLabel(item)}: изменено количество. Было: ${
                oldQty || "—"
              }. Стало: ${newQty || "—"}`
            )
          );
        }

        const oldPlanned = oldItem.planned_date || "";
        const newPlanned = item.plannedDate || "";
        if (oldPlanned !== newPlanned) {
          autoCommentEntries.push(
            buildCommentEntry(
              user.name,
              `Позиция ${getItemLabel(
                item
              )}: изменена плановая дата поставки. Было: ${formatDate(
                oldPlanned || null
              )}. Стало: ${formatDate(newPlanned || null)}`
            )
          );
        }

        const oldStatus = oldItem.status || "Новый";
        const newStatus = item.status || "Новый";
        if (oldStatus !== newStatus) {
          autoCommentEntries.push(
            buildCommentEntry(
              user.name,
              `Позиция ${getItemLabel(item)}: изменен статус. Было: ${oldStatus}. Стало: ${newStatus}`
            )
          );
        }

        const oldReplacement = oldItem.replacement_article || "";
        const newReplacement = item.hasReplacement
          ? item.replacementArticle || ""
          : "";
        if (oldReplacement !== newReplacement) {
          autoCommentEntries.push(
            buildCommentEntry(
              user.name,
              `Позиция ${getItemLabel(item)}: изменена замена. Было: ${
                oldReplacement || "—"
              }. Стало: ${newReplacement || "—"}`
            )
          );
        }
      }

      let nextComment = form.comment || "";

      if (autoCommentEntries.length > 0) {
        nextComment = appendCommentEntries(nextComment, autoCommentEntries);
      }

      if (form.newComment.trim()) {
        nextComment = mergeComments(nextComment, user.name, form.newComment);
      }

      const headerPayload = {
        client_order: form.clientOrder,
        order_date: form.orderDate || null,
        comment: nextComment,
        updated_by: user.name,
        updated_at: formatDateTimeForDb(),
      };

      const { error: orderError } = await supabase
        .from("orders_v2")
        .update(headerPayload)
        .eq("id", order.id);

      if (orderError) {
        console.error("Ошибка обновления заказа:", orderError);
        showToast("Ошибка обновления заказа", {
          description: orderError.message,
          variant: "error",
        });
        return;
      }

      for (const item of validItems) {
        const itemPayload = {
          order_id: order.id,
          article: item.article,
          replacement_article: item.hasReplacement ? item.replacementArticle : null,
          name: item.name,
          quantity: item.quantity,
          planned_date: item.plannedDate || null,
          status: item.status,
          delivered_date: item.deliveredDate || null,
          canceled_date: item.canceledDate || null,
        };

        const { error } = await supabase
          .from("order_items")
          .update(itemPayload)
          .eq("id", item.id!);

        if (error) {
          console.error("Ошибка обновления позиции:", error);
          showToast("Ошибка обновления позиции", {
            description: error.message,
            variant: "error",
          });
          return;
        }
      }

      await loadOrder();
      showToast("Заказ обновлён", { variant: "success" });
    } finally {
      setSaving(false);
    }
  };

  const removeOrder = async () => {
    if (!user || !order) return;

    if (user.role !== "admin") {
      showToast("Удаление недоступно", {
        description: "Удалять заказы может только администратор.",
        variant: "error",
      });
      return;
    }

    const confirmed = await requestConfirmation({
      title: "Удалить заказ?",
      description: "Это действие удалит заказ и все его позиции.",
      confirmText: "Удалить",
      variant: "danger",
    });

    if (!confirmed) return;

    setRemoving(true);

    try {
      const { error: itemsError } = await supabase
        .from("order_items")
        .delete()
        .eq("order_id", order.id);

      if (itemsError) {
        console.error("Ошибка удаления позиций:", itemsError);
        showToast("Ошибка удаления позиций", {
          description: itemsError.message,
          variant: "error",
        });
        return;
      }

      const { error: orderError } = await supabase
        .from("orders_v2")
        .delete()
        .eq("id", order.id);

      if (orderError) {
        console.error("Ошибка удаления заказа:", orderError);
        showToast("Ошибка удаления заказа", {
          description: orderError.message,
          variant: "error",
        });
        return;
      }

      showToast("Заказ удалён", { variant: "success" });
      router.push("/");
    } finally {
      setRemoving(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <ToastViewport
          toasts={toasts}
          onClose={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
        />
        <LoginForm
          loginForm={loginForm}
          setLoginForm={setLoginForm}
          loginError={loginError}
          onLogin={login}
        />
      </>
    );
  }

  return (
    <>
      <ToastViewport
        toasts={toasts}
        onClose={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
      />

      <AppDialog
        open={confirmDialog.open}
        title={confirmDialog.title}
        description={confirmDialog.description}
        confirmText={confirmDialog.confirmText}
        variant={confirmDialog.variant}
        loading={removing}
        onConfirm={() => closeConfirmDialog(true)}
        onCancel={() => closeConfirmDialog(false)}
      />

      <AppDialog
        open={promptDialog.open}
        title={promptDialog.title}
        description={promptDialog.description}
        confirmText={promptDialog.confirmText}
        inputLabel={promptDialog.inputLabel}
        inputPlaceholder={promptDialog.inputPlaceholder}
        inputValue={promptDialog.value}
        onInputChange={(value) =>
          setPromptDialog((prev) => ({
            ...prev,
            value,
          }))
        }
        onConfirm={() => closePromptDialog(promptDialog.value)}
        onCancel={() => closePromptDialog(null)}
      />

      <div className="min-h-screen bg-slate-100/80 p-3 md:p-8">
        <div className="mx-auto max-w-7xl space-y-6">
          <div className="overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_12px_36px_rgba(15,23,42,0.08)]">
            <div className="relative bg-gradient-to-r from-slate-950 via-slate-900 to-slate-800 px-5 py-5 text-white md:px-8 md:py-7">
              <div className="absolute inset-y-0 right-0 w-[38%] bg-[radial-gradient(circle_at_top_right,rgba(59,130,246,0.18),transparent_55%)] pointer-events-none" />

              <div className="relative flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0">
                  <div className="flex items-start gap-6">
                    <div className="shrink-0 pt-1">
                      <AppLogo compact showText={false} />
                    </div>

                    <div className="min-w-0">
                      <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-200 md:text-[11px]">
                        Карточка заказа
                      </div>

                      <h1 className="mt-3 text-[28px] font-semibold tracking-tight text-white md:text-[54px] md:leading-[1.02]">
                        {form.clientOrder || "Заказ"}
                      </h1>

                      <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300 md:text-[17px]">
                        Полноценная страница редактирования заказа и его позиций.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="relative flex flex-col gap-3 lg:min-w-[340px] lg:items-end">
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:justify-end">
                    <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm text-white backdrop-blur">
                      {profileLoading
                        ? "Загрузка профиля..."
                        : `${user.name} · ${
                            user.role === "admin"
                              ? "Администратор"
                              : user.role === "supplier"
                              ? "Поставщик"
                              : "Наблюдатель"
                          }`}
                    </div>

                    <button
                      onClick={logout}
                      className="rounded-2xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-medium text-slate-100 transition hover:bg-white/10"
                    >
                      Выйти
                    </button>
                  </div>

                  <div className="flex w-full flex-col gap-2 sm:flex-row lg:w-auto">
                    <Link
                      href="/"
                      className="rounded-2xl border border-white/15 bg-white/10 px-5 py-3 text-center text-sm font-medium text-white transition hover:bg-white/15"
                    >
                      Назад к списку
                    </Link>

                    {user.role === "admin" ? (
                      <button
                        onClick={removeOrder}
                        className="rounded-2xl border border-rose-200/30 bg-white/10 px-5 py-3 text-sm font-medium text-white transition hover:bg-white/15"
                      >
                        Удалить заказ
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="rounded-[28px] bg-white p-10 text-center text-sm text-slate-500 shadow-[0_10px_28px_rgba(15,23,42,0.06)] ring-1 ring-slate-200">
              Загрузка заказа...
            </div>
          ) : !order ? (
            <div className="rounded-[28px] bg-white p-10 text-center text-sm text-slate-500 shadow-[0_10px_28px_rgba(15,23,42,0.06)] ring-1 ring-slate-200">
              Заказ не найден.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
                <StatMini
                  title="Статус"
                  value={orderStatus}
                  badgeClass={statusClasses(orderStatus)}
                />
                <StatMini
                  title="Тип"
                  value={form.orderType || "Стандартный"}
                  badgeClass={orderTypeClasses(form.orderType || "Стандартный")}
                />
                <StatMini title="Плановая" value={formatDate(plannedDate)} />
                <StatMini title="Полная поставка" value={formatDate(fullDeliveredDate)} />
              </div>

              <div className="grid gap-5 xl:grid-cols-[1.55fr_0.95fr]">
                <div className="space-y-5">
                  <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-[0_10px_28px_rgba(15,23,42,0.06)] md:p-6">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                          Основная информация
                        </div>
                        <h2 className="mt-2 text-[30px] font-semibold tracking-tight text-slate-900">
                          Параметры заказа
                        </h2>
                      </div>

                      <div className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-600">
                        ID: {order.id}
                      </div>
                    </div>

                    <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                      <FieldBlock label="Номер клиентского заказа">
                        <input
                          value={form.clientOrder}
                          disabled={!canEditOrderTextFields || saving}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, clientOrder: e.target.value }))
                          }
                          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-900 outline-none focus:border-slate-400 focus:bg-white disabled:bg-slate-100 disabled:text-slate-500"
                        />
                      </FieldBlock>

                      <FieldBlock label="Дата заказа">
                        <input
                          type="date"
                          value={form.orderDate}
                          disabled={!canEditOrderTextFields || saving}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, orderDate: e.target.value }))
                          }
                          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-900 outline-none focus:border-slate-400 focus:bg-white disabled:bg-slate-100 disabled:text-slate-500"
                        />
                      </FieldBlock>

                      <FieldBlock label="Тип заказа">
                        <select
                          value={form.orderType}
                          disabled
                          className="w-full rounded-2xl border border-slate-200 bg-slate-100 px-4 py-3.5 text-sm text-slate-500 outline-none"
                        >
                          {ORDER_TYPE_OPTIONS.map((type) => (
                            <option key={type} value={type}>
                              {type}
                            </option>
                          ))}
                        </select>
                      </FieldBlock>

                      <FieldBlock label="Примечание">
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-500">
                          Тип заказа на отдельной странице не редактируется
                        </div>
                      </FieldBlock>
                    </div>
                  </section>

                  {user.role !== "viewer" ? (
                    <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-[0_10px_28px_rgba(15,23,42,0.06)] md:p-6">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                            Массовые действия
                          </div>
                          <h2 className="mt-2 text-[30px] font-semibold tracking-tight text-slate-900">
                            Быстрое применение
                          </h2>
                        </div>

                        <div className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-600">
                          Для всех позиций
                        </div>
                      </div>

                      <div className="mt-6 grid grid-cols-1 gap-4">
                        <div className="rounded-[24px] border border-slate-200 bg-slate-50/70 p-4">
                          <div className="grid grid-cols-1 gap-3 md:grid-cols-[260px_auto] md:items-end">
                            <FieldBlock label="Плановая дата для всех позиций" compact>
                              <input
                                type="date"
                                min={getTodayDate()}
                                value={form.bulkPlannedDate}
                                disabled={saving}
                                onChange={(e) =>
                                  setForm((prev) => ({
                                    ...prev,
                                    bulkPlannedDate: e.target.value,
                                  }))
                                }
                                className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3.5 text-sm text-slate-900 outline-none focus:border-slate-400"
                              />
                            </FieldBlock>

                            <button
                              onClick={applyBulkPlannedDate}
                              disabled={saving}
                              className="w-full rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 md:w-auto"
                            >
                              Применить дату ко всем
                            </button>
                          </div>
                        </div>

                        <div className="rounded-[24px] border border-slate-200 bg-slate-50/70 p-4">
                          <div className="grid grid-cols-1 gap-3 md:grid-cols-[260px_auto] md:items-end">
                            <FieldBlock label="Статус для всех позиций" compact>
                              <select
                                value={form.bulkStatus}
                                disabled={saving}
                                onChange={(e) =>
                                  setForm((prev) => ({
                                    ...prev,
                                    bulkStatus: e.target.value,
                                  }))
                                }
                                className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3.5 text-sm text-slate-900 outline-none focus:border-slate-400"
                              >
                                {STATUS_OPTIONS.map((status) => (
                                  <option key={status} value={status}>
                                    {status}
                                  </option>
                                ))}
                              </select>
                            </FieldBlock>

                            <button
                              onClick={applyBulkStatus}
                              disabled={saving}
                              className="w-full rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 md:w-auto"
                            >
                              Применить статус ко всем
                            </button>
                          </div>
                        </div>
                      </div>
                    </section>
                  ) : null}

                  <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-[0_10px_28px_rgba(15,23,42,0.06)] md:p-6">
                    <div className="mb-5 flex items-start justify-between gap-3">
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                          Позиции
                        </div>
                        <h2 className="mt-2 text-[30px] font-semibold tracking-tight text-slate-900">
                          Состав заказа
                        </h2>
                      </div>

                      <div className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-600">
                        {form.items.length} шт.
                      </div>
                    </div>

                    <div className="mb-5 rounded-[24px] border border-slate-200 bg-slate-50/80 px-4 py-4">
                      <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-slate-500">
                        <span>Прогресс исполнения</span>
                        <span className="text-slate-700">
                          {progress.delivered}/{progress.total}
                        </span>
                      </div>

                      <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="bg-emerald-500"
                          style={{
                            width:
                              progress.total > 0
                                ? `${(progress.delivered / progress.total) * 100}%`
                                : "0%",
                          }}
                        />
                        <div
                          className="bg-rose-500"
                          style={{
                            width:
                              progress.total > 0
                                ? `${(progress.canceled / progress.total) * 100}%`
                                : "0%",
                          }}
                        />
                        <div
                          className="bg-slate-300"
                          style={{
                            width:
                              progress.total > 0
                                ? `${(progress.active / progress.total) * 100}%`
                                : "0%",
                          }}
                        />
                      </div>
                    </div>

                    <div className="space-y-4">
                      {form.items.map((item, index) => {
                        const itemOverdue = isItemOverdue({
                          id: item.id || -(index + 1),
                          order_id: order.id,
                          article: item.article || null,
                          replacement_article: item.hasReplacement
                            ? item.replacementArticle || null
                            : null,
                          name: item.name || null,
                          quantity: item.quantity || null,
                          planned_date: item.plannedDate || null,
                          status: item.status || "Новый",
                          delivered_date: item.deliveredDate || null,
                          canceled_date: item.canceledDate || null,
                        });

                        const eventLabel =
                          item.status === "Поставлен"
                            ? `Поставка: ${formatDate(item.deliveredDate || null)}`
                            : item.status === "Отменен"
                            ? `Отмена: ${formatDate(item.canceledDate || null)}`
                            : itemOverdue
                            ? "Просрочено"
                            : "Без события";

                        return (
                          <div
                            key={item.id || `item-${index}`}
                            className={`overflow-hidden rounded-[26px] border bg-white shadow-[0_8px_22px_rgba(15,23,42,0.04)] transition ${
                              itemOverdue
                                ? "border-rose-200 ring-1 ring-rose-100"
                                : "border-slate-200"
                            }`}
                          >
                            <div
                              className={`border-b px-4 py-3 md:px-5 ${
                                itemOverdue
                                  ? "border-rose-100 bg-rose-50/70"
                                  : "border-slate-100 bg-slate-50/80"
                              }`}
                            >
                              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                <div className="flex flex-wrap items-center gap-2">
                                  <div className="rounded-full bg-slate-900 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-white">
                                    Позиция {index + 1}
                                  </div>

                                  <span
                                    className={`inline-flex rounded-full px-3 py-1 text-[11px] font-medium ${statusClasses(
                                      item.status || "Новый"
                                    )}`}
                                  >
                                    {item.status || "Новый"}
                                  </span>

                                  {itemOverdue ? (
                                    <div className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[10px] font-medium text-rose-700">
                                      Просрочено
                                    </div>
                                  ) : null}

                                  {item.hasReplacement ? (
                                    <div className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-medium text-amber-700">
                                      Есть замена
                                    </div>
                                  ) : null}
                                </div>

                                <div className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-600">
                                  {eventLabel}
                                </div>
                              </div>
                            </div>

                            <div className="p-4 md:p-5">
                              <div className="grid grid-cols-1 gap-4 md:grid-cols-[1.45fr_1.35fr_0.55fr_0.85fr_0.85fr]">
                                <FieldBlock label="Артикул" compact>
                                  <input
                                    value={item.article}
                                    disabled={!canEditItemMainFields || saving}
                                    onChange={(e) =>
                                      updateItemField(index, "article", e.target.value)
                                    }
                                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 font-mono text-[13px] text-slate-900 outline-none focus:border-slate-400 focus:bg-white disabled:bg-slate-100 disabled:text-slate-500"
                                  />
                                </FieldBlock>

                                <FieldBlock label="Наименование" compact>
                                  <input
                                    value={item.name}
                                    disabled={!canEditItemMainFields || saving}
                                    onChange={(e) =>
                                      updateItemField(index, "name", e.target.value)
                                    }
                                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-900 outline-none focus:border-slate-400 focus:bg-white disabled:bg-slate-100 disabled:text-slate-500"
                                  />
                                </FieldBlock>

                                <FieldBlock label="Кол-во" compact>
                                  <input
                                    value={item.quantity}
                                    disabled={!canEditItemMainFields || saving}
                                    onChange={(e) =>
                                      updateItemField(index, "quantity", e.target.value)
                                    }
                                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-900 outline-none focus:border-slate-400 focus:bg-white disabled:bg-slate-100 disabled:text-slate-500"
                                  />
                                </FieldBlock>

                                <FieldBlock label="Плановая" compact>
                                  <input
                                    type="date"
                                    min={getTodayDate()}
                                    value={item.plannedDate}
                                    disabled={!canEditItemStatusFields || saving}
                                    onChange={(e) =>
                                      updateItemField(index, "plannedDate", e.target.value)
                                    }
                                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-900 outline-none focus:border-slate-400 focus:bg-white disabled:bg-slate-100 disabled:text-slate-500"
                                  />
                                </FieldBlock>

                                <FieldBlock label="Статус" compact>
                                  <select
                                    value={item.status}
                                    disabled={!canEditItemStatusFields || saving}
                                    onChange={(e) =>
                                      updateItemField(index, "status", e.target.value)
                                    }
                                    className={`w-full rounded-2xl border px-4 py-3.5 text-sm outline-none disabled:bg-slate-100 disabled:text-slate-500 ${statusSelectClasses(
                                      item.status || "Новый"
                                    )}`}
                                  >
                                    {STATUS_OPTIONS.map((status) => (
                                      <option key={status} value={status}>
                                        {status}
                                      </option>
                                    ))}
                                  </select>
                                </FieldBlock>
                              </div>

                              <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-[220px_1.45fr_280px] md:items-end">
                                <label className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-700">
                                  <input
                                    type="checkbox"
                                    checked={item.hasReplacement}
                                    disabled={!canEditItemStatusFields || saving}
                                    onChange={(e) =>
                                      updateItemField(index, "hasReplacement", e.target.checked)
                                    }
                                    className="h-4 w-4 rounded border-slate-300"
                                  />
                                  Есть замена
                                </label>

                                <FieldBlock label="Артикул замены" compact>
                                  <input
                                    value={item.replacementArticle}
                                    disabled={
                                      !canEditItemStatusFields ||
                                      !item.hasReplacement ||
                                      saving
                                    }
                                    onChange={(e) =>
                                      updateItemField(
                                        index,
                                        "replacementArticle",
                                        e.target.value
                                      )
                                    }
                                    placeholder="Укажи актуальный артикул"
                                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 font-mono text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-400 focus:bg-white disabled:bg-slate-100 disabled:text-slate-500"
                                  />
                                </FieldBlock>

                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                  <FieldBlock label="Поставка" compact>
                                    <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-700">
                                      {formatDate(item.deliveredDate || null)}
                                    </div>
                                  </FieldBlock>

                                  <FieldBlock label="Отмена" compact>
                                    <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-700">
                                      {formatDate(item.canceledDate || null)}
                                    </div>
                                  </FieldBlock>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>

                <div className="space-y-5">
                  <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-[0_10px_28px_rgba(15,23,42,0.06)] md:p-6">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                      Сводка
                    </div>
                    <h2 className="mt-2 text-[30px] font-semibold tracking-tight text-slate-900">
                      Ключевые данные
                    </h2>

                    <div className="mt-6 grid grid-cols-1 gap-4">
                      <InfoRow label="Дата заказа" value={formatDate(form.orderDate || null)} />
                      <InfoRow
                        label="Последнее изменение"
                        value={
                          order.updated_at
                            ? `${order.updated_by || "—"} · ${formatDateTimeForView(
                                order.updated_at
                              )}`
                            : "—"
                        }
                      />

                      {hasComment(form.comment) ? (
                        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3.5 text-sm text-slate-700">
                          В заказе есть история комментариев.
                        </div>
                      ) : null}

                      {hasReplacementInOrder(viewItems) ? (
                        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-700">
                          В заказе есть позиции с заменами.
                        </div>
                      ) : null}
                    </div>
                  </section>

                  <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-[0_10px_28px_rgba(15,23,42,0.06)] md:p-6">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                      История
                    </div>
                    <h2 className="mt-2 text-[30px] font-semibold tracking-tight text-slate-900">
                      Комментарии и изменения
                    </h2>

                    <div className="mt-6 max-h-80 space-y-3 overflow-y-auto pr-1">
                      {parsedComments.length === 0 ? (
                        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3.5 text-sm text-slate-500">
                          Комментариев пока нет.
                        </div>
                      ) : (
                        parsedComments.map((entry, index) => (
                          <div
                            key={`${entry.datetime}-${entry.author}-${index}`}
                            className="rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3.5"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="text-xs font-semibold text-slate-800">
                                {entry.author}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {entry.datetime}
                              </div>
                            </div>
                            <div className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                              {entry.text}
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="mt-5">
                      <FieldBlock label="Новый комментарий">
                        <textarea
                          value={form.newComment}
                          disabled={!canComment || saving}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, newComment: e.target.value }))
                          }
                          className="min-h-[140px] w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-900 outline-none focus:border-slate-400 focus:bg-white disabled:bg-slate-100 disabled:text-slate-500"
                        />
                      </FieldBlock>
                    </div>
                  </section>

                  <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-[0_10px_28px_rgba(15,23,42,0.06)] md:p-6">
                    <button
                      onClick={saveOrder}
                      disabled={saving}
                      className="w-full rounded-2xl bg-slate-900 px-5 py-4 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {saving ? "Сохранение..." : "Сохранить изменения"}
                    </button>
                  </section>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}

function StatMini({
  title,
  value,
  badgeClass,
}: {
  title: string;
  value: string;
  badgeClass?: string;
}) {
  return (
    <div className="rounded-[24px] bg-white p-5 shadow-[0_10px_28px_rgba(15,23,42,0.06)] ring-1 ring-slate-200">
      <div className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
        {title}
      </div>
      <div className="mt-3">
        {badgeClass ? (
          <span className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${badgeClass}`}>
            {value}
          </span>
        ) : (
          <div className="text-base font-semibold text-slate-900">{value}</div>
        )}
      </div>
    </div>
  );
}

function FieldBlock({
  label,
  children,
  compact = false,
}: {
  label: string;
  children: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div>
      <label
        className={`block font-medium text-slate-700 ${
          compact ? "mb-1.5 text-xs uppercase tracking-[0.12em] text-slate-500" : "mb-2 text-sm"
        }`}
      >
        {label}
      </label>
      {children}
    </div>
  );
}

function InfoRow({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
        {label}
      </div>
      <div className="mt-1 text-sm leading-6 text-slate-700">{value}</div>
    </div>
  );
}