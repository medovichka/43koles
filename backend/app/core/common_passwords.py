"""Короткий словарь распространённых паролей (нижний регистр). Дополняется эвристиками в security.py."""
COMMON_PASSWORDS: frozenset[str] = frozenset(
    """
    password password1 password123 passw0rd p@ssw0rd qwerty qwerty123 qwertyuiop qwerty1234 1234567890
    12345678910 123456789 12345678 1q2w3e4r 1q2w3e4r5t 1qaz2wsx zaq12wsx qazwsxedc asdfghjkl zxcvbnm
    iloveyou letmein welcome welcome1 admin admin123 administrator monkey dragon football baseball
    superman batman master shadow sunshine princess trustno1 abc123 abcd1234 abcdefghij qwertyasdf
    йцукенгшщз йцукен123 пароль пароль123 password01 пароль1234 привет123 qwerty12345 1234qwer
    123123123 1111111111 0000000000 0123456789 9876543210 123qwe123 qwe123qwe q1w2e3r4t5 q1w2e3r4
    velosiped velosiped1 bicycle bicycle1 cycling123 kolesa43 43kolesa 43kolesa43 kirov43 kirov1234
    """.split()
)
