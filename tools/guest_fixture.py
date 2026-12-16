"""Isolate gameplay checks from the first-visit flow covered by check_release.py."""


def guest_page(browser, **options):
    """Start a fresh profile that declined analytics on the public game only."""
    page = browser.new_page(**options)
    page.add_init_script("""
        if (window === window.top && location.origin === 'https://crazydann.github.io' &&
            ['/golfer_maker/', '/golfer_maker/index.html'].includes(location.pathname)) {
            localStorage.setItem('golfer-maker.analytics.v3.declined', '20261216')
        }
    """)
    return page
