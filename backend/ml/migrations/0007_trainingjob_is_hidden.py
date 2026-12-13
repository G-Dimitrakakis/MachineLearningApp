from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("ml", "0006_trainingjob_algorithms")]

    operations = [
        migrations.AddField(
            model_name="trainingjob",
            name="is_hidden",
            field=models.BooleanField(db_index=True, default=False),
        ),
    ]
