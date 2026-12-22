import { Module } from '@nestjs/common';
import { ReferenceDataController } from './reference-data.controller';
import { ReferenceDataRepository } from './reference-data.repository';
import { ReferenceDataService } from './reference-data.service';

@Module({
  controllers: [ReferenceDataController],
  providers: [ReferenceDataService, ReferenceDataRepository],
})
export class ReferenceDataModule {}
