import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { RegisterSchema, type RegisterInput } from '@workflow/shared';
import { api } from '../lib/api';
import { setAuth } from '../hooks/useAuth';
import AuthLayout, { ChampMotDePasse, ChampTexte } from '../components/AuthLayout';

export default function RegisterPage() {
    const navigate = useNavigate();
    const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<RegisterInput>({
        resolver: zodResolver(RegisterSchema),
    });

    async function onSubmit(data: RegisterInput) {
        try {
            const res = await api.post<{ token: string; user: { id: string; email: string } }>(
                '/auth/register', data
            );
            setAuth(res.user, res.token);
            window.location.href = '/dashboard';
            toast.success('Compte créé avec succès');
        } catch (err) {
            toast.error((err as Error).message || 'Inscription échouée');
        }
    }

    return (
        <AuthLayout
            titre="Créer un compte"
            sousTitre="Reliez déclencheurs, agents IA et actions"
            pied={<>Déjà un compte ?{' '}<Link to="/login" className="text-indigo-700 hover:underline font-medium">Se connecter</Link></>}
        >
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
                <ChampTexte
                    id="email" label="Adresse email" type="email" placeholder="vous@example.com" autoComplete="email" autoFocus
                    erreur={errors.email?.message} {...register('email')}
                />
                <ChampMotDePasse
                    id="password" label="Mot de passe" placeholder="Minimum 8 caractères" autoComplete="new-password"
                    aide="Au moins 8 caractères." erreur={errors.password?.message} {...register('password')}
                />
                <button type="submit" disabled={isSubmitting} className="btn-primary w-full !py-2.5">
                    {isSubmitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Création…</> : 'Créer mon compte'}
                </button>
            </form>
        </AuthLayout>
    );
}
