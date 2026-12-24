from pika import ConnectionParameters, PlainCredentials
import os


FLASK_SECRET_KEY = os.getenv("FLASK_SECRET_KEY", "default_secret_key")
FLASK_PORT = os.getenv("FLASK_PORT", 5000)
FLASK_DOMAIN="crossdaun.duckdns.org"

rabbitmq_user = os.getenv("RABBITMQ_USER" )
rabbitmq_password = os.getenv("RABBITMQ_PASSWORD" )
rabbitmq_host = os.getenv("RABBITMQ_HOST" )

CONNECTION_PARAMS = None
if rabbitmq_host and rabbitmq_user and rabbitmq_password:
    CONNECTION_PARAMS = ConnectionParameters(
        host=rabbitmq_host,
        port=5672,
        virtual_host='/',
        credentials=PlainCredentials(rabbitmq_user, rabbitmq_password),
        socket_timeout=3,
        stack_timeout=5,
        blocked_connection_timeout=5,
    )

DISCORD_TOKEN = os.getenv("DISCORD_TOKEN")
DISCORD_GUILD_ID=619593521153966101
DISCORD_CHANNEL_ID = 766736241960943653

INVITE_ROLE=1308902443974787112
BOT_USERNAME = 'CrossDaun#3072'


TELEGRAM_TOKEN = os.getenv("TELEGRAMM_TOKEN")
SQLALCHEMY_DATABASE_URI = os.getenv(
    "SQLALCHEMY_DATABASE_URI",
    f"mysql+pymysql://{os.getenv('MYSQL_USER')}:{os.getenv('MYSQL_PASSWORD')}@{os.getenv('MYSQL_HOST')}:3306/{os.getenv('MYSQL_DATABASE')}"
)
TELEGRAM_CHAT_ID = -1001970834344
#1059959321 sunya
#874183602
ADMIN_ID=874183602
MODER_ID=1059959321  # модер голосования
POKER_MODER_ID=938758332  # модер покера

TELEGRAM_BOT_USERNAME = "DipNekoBot"

