export type ToastData = {
  id: number;
  message: string;
  action?: { label: string; run: () => void };
};

let nextId = 0;
let list = $state.raw<ToastData[]>([]);

export const toasts = {
  get list(): ToastData[] {
    return list;
  },
  show(message: string, action?: ToastData['action']) {
    list = [...list, { id: nextId++, message, action }];
  },
  dismiss(id: number) {
    list = list.filter((toast) => toast.id !== id);
  }
};
