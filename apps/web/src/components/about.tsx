type ShotProps = {
    name: string;
    alt: string;
    width: number;
    height: number;
    className: string;
};

function Shot({ name, alt, width, height, className }: ShotProps) {
    return (
        <div className={className}>
            {(["light", "dark"] as const).map((theme) => (
                <img
                    key={theme}
                    className={`about-img ${theme}`}
                    src={`/screens/${name}-${theme}.webp`}
                    alt={theme === "light" ? alt : ""}
                    width={width}
                    height={height}
                    loading="lazy"
                />
            ))}
        </div>
    );
}

const FEATURES = [
    {
        kicker: "Net worth",
        title: "Your net worth and what it's made of",
        text: "Cash, investments and debt in one total, with a chart of how it changed over a week, a month or a year.",
        shot: "networth",
        alt: "The net worth screen with a total, its mix and recent activity",
    },
    {
        kicker: "Accounts",
        title: "Accounts in any currency",
        text: "Add bank accounts, cards, brokers and loans. Balances in other currencies are converted to yours.",
        shot: "accounts",
        alt: "The accounts screen with cash accounts and investment accounts",
    },
    {
        kicker: "Investments",
        title: "Stocks, ETFs and crypto",
        text: "Add holdings by hand or from a broker screenshot. Prices update automatically, and you see your allocation, the gain on each position and every buy. Recurring buys are logged for you.",
        shot: "investments",
        alt: "The investments view with portfolio allocation and the positions held at a broker",
    },
    {
        kicker: "Spending",
        title: "Spending by month",
        text: "Tag your expenses, set a monthly budget per tag and compare months. Recurring entries are logged automatically.",
        shot: "spending",
        alt: "The spending screen with a monthly total, a breakdown by tag and a chart by month",
    },
    {
        kicker: "Ask your AI",
        title: "Ask Claude or ChatGPT about your money",
        text: "Connect an AI app and ask where your money went last month or how your portfolio is doing. It can read your balances, spending and investments to answer, and it can't change anything. You can remove its access at any time.",
        shot: "ai",
        alt: "The settings screen with the address to connect an AI app and a connected app that can be removed",
    },
];

const ALSO = [
    "Split costs with friends through a shared link",
    "Import entries and holdings from a screenshot",
    "Hide all amounts",
    "Export your transactions as CSV",
];

const APK_URL = "https://github.com/Syozik/lofit/releases/latest/download/lofit.apk";

export function About() {
    return (
        <main className="about">
            <div className="about-page">
                <header className="about-top">
                    <a className="wordmark about-mark" href="/about">
                        lofit
                    </a>
                    <a className="btn btn-ghost" href="/">
                        Sign in
                    </a>
                </header>

                <section className="about-hero">
                    <span className="kicker accent">Net worth tracker</span>
                    <h1 className="about-title">All your financials, in one place.</h1>
                    <p className="about-lead">
                        lofit tracks your accounts, investments, debts and spending, and adds them up into your net
                        worth.
                    </p>
                    <div className="about-actions">
                        <a className="btn btn-primary about-cta" href="/">
                            Create an account
                        </a>
                        <a className="btn btn-secondary about-cta" href={APK_URL}>
                            Download for Android
                        </a>
                    </div>
                </section>

                <Shot
                    name="desktop"
                    alt="lofit on a desktop, showing net worth, its trend and recent activity"
                    width={1920}
                    height={1200}
                    className="about-wide"
                />

                {FEATURES.map((feature) => (
                    <section key={feature.kicker} className="about-feature">
                        <div className="about-copy">
                            <span className="kicker accent">{feature.kicker}</span>
                            <h2 className="about-heading">{feature.title}</h2>
                            <p className="about-text">{feature.text}</p>
                        </div>
                        <Shot name={feature.shot} alt={feature.alt} width={780} height={1688} className="about-phone" />
                    </section>
                ))}

                <section className="about-also">
                    <span className="kicker">Also</span>
                    <ul className="about-list">
                        {ALSO.map((item) => (
                            <li key={item}>{item}</li>
                        ))}
                    </ul>
                </section>

                <footer className="about-foot">
                    <span className="wordmark">lofit</span>
                    <a className="btn btn-primary" href="/">
                        Create an account
                    </a>
                </footer>
            </div>
        </main>
    );
}
