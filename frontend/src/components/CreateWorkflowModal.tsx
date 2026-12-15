import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { CreateWorkflowSchema, type CreateWorkflowInput } from '@workflow/shared';
import { api } from '../lib/api';
import type { Workflow } from '@workflow/shared';

interface Props {
    onClose: () => void;
    onCreated: (wf: Workflow) => void;
}

export default function CreateWorkflowModal({ onClose, onCreated }: Props) {
    const qc = useQueryClient();
    const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<CreateWorkflowInput>({
        resolver: zodResolver(CreateWorkflowSchema),
    });

    const createMut = useMutation({
        mutationFn: (data: CreateWorkflowInput) => api.post<Workflow>('/workflows/', data),
        onSuccess: (wf) => {
            qc.invalidateQueries({ queryKey: ['workflows'] });
            toast.success('Workflow créé');
            onCreated(wf);
        },
        onError: (e: Error) => toast.error(e.message),
    });

    return (
        <div className="fixed inset-0 bg-navy-950/40 flex items-center justify-center z-50 p-4">
            <div className="card w-full max-w-md p-6 shadow-panel">
                <div className="flex items-center justify-between mb-6">
                    <h2 className="text-lg font-semibold text-slate-900">Nouveau workflow</h2>
                    <button onClick={onClose} className="btn-ghost btn-sm p-1">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <form onSubmit={handleSubmit((d) => createMut.mutate(d))} className="space-y-4">
                    <div>
                        <label className="label">Nom *</label>
                        <input {...register('name')} className="input" placeholder="Mon workflow" autoFocus />
                        {errors.name && <p className="text-red-500 text-xs mt-1">{errors.name.message}</p>}
                    </div>
                    <div>
                        <label className="label">Description</label>
                        <textarea {...register('description')} className="input resize-none" rows={3} placeholder="Description optionnelle..." />
                    </div>
                    <div className="flex gap-3 justify-end pt-2">
                        <button type="button" onClick={onClose} className="btn-secondary">Annuler</button>
                        <button type="submit" disabled={isSubmitting} className="btn-primary">
                            {isSubmitting ? 'Création...' : 'Créer'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
