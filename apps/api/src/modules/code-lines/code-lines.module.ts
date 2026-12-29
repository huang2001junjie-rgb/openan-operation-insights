import { Module } from '@nestjs/common';
import { CodeLinesController } from './code-lines.controller';
import { CodeLinesService } from './code-lines.service';

@Module({
  controllers: [CodeLinesController],
  providers: [CodeLinesService],
})
export class CodeLinesModule {}