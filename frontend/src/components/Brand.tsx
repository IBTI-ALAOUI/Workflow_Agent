export function BrandMark({ size = 32 }: { size?: number }) {
    return (
        <div
            className="rounded-xl bg-indigo-500 flex items-center justify-center shrink-0"
            style={{ width: size, height: size }}
            aria-hidden
        >
            <svg width={size * 0.55} height={size * 0.55} viewBox="0 0 24 24" fill="none">
                <circle cx="6" cy="12" r="2.2" fill="white" />
                <circle cx="18" cy="6" r="2.2" fill="#FFC5BC" />
                <circle cx="18" cy="18" r="2.2" fill="#34D399" />
                <path d="M8 12h8M16.2 7.6L8.8 11.2M16.2 16.4L8.8 12.8" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
        </div>
    );
}

export function BrandWordmark({ light = false }: { light?: boolean }) {
    return (
        <div className="flex items-center gap-2.5">
            <div className={light ? '' : 'rounded-lg bg-indigo-500 p-1'}>
                <BrandMark size={light ? 44 : 24} />
            </div>
            <div>
                <p className="font-bold text-lg leading-none text-navy-900">Nodus</p>
                <p className={`text-xs mt-1 ${'text-navy-700'}`}>Workflows d’agents</p>
            </div>
        </div>
    );
}
