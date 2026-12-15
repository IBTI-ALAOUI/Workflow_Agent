interface Props {
    title: string;
    message: string;
    confirmLabel?: string;
    variant?: 'danger' | 'default';
    onConfirm: () => void;
    onCancel: () => void;
}

export default function ConfirmDialog({ title, message, confirmLabel = 'Confirmer', variant = 'default', onConfirm, onCancel }: Props) {
    return (
        <div className="fixed inset-0 bg-navy-950/40 flex items-center justify-center z-50 p-4">
            <div className="card w-full max-w-md p-6 shadow-panel">
                <h3 className="text-lg font-semibold text-slate-900 mb-2">{title}</h3>
                <p className="text-slate-600 text-sm mb-6">{message}</p>
                <div className="flex gap-3 justify-end">
                    <button onClick={onCancel} className="btn-secondary">Annuler</button>
                    <button
                        onClick={onConfirm}
                        className={variant === 'danger' ? 'btn-danger' : 'btn-primary'}
                    >
                        {confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    );
}
